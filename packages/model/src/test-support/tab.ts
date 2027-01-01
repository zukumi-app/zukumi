/// <reference lib="esnext.typedarrays" />
import * as Y from 'yjs';
import type { Id, Seq } from '../base.ts';
import { createBoardClient, type BoardClient } from '../client/index.ts';
import type { KeptText, Outcome, SettledTransaction } from '../client/outcome.ts';
import type { OwnText, QueuedTransaction } from '../client/queue.ts';
import { createHistory, reverseOperations, type History } from '../history.ts';
import type { Operation, Overruled, Transaction } from '../operations.ts';
import { PROTOCOL_VERSION, type ServerMessage } from '../protocol.ts';
import type { BoardSimulation, SimulatedConnection, SimulatedPerson } from '../testing.ts';
import type { PendingStep } from '../values-before.ts';
import { openTextDoc, readRichText, textFragment } from '../text/index.ts';

const field = 'text';

interface TabOptions {
  board: BoardSimulation;
  person: SimulatedPerson;
  now: () => number;
  newId: () => Id;
}

/** Browser tab with everything around the board client: storage, connection, history, editor. */
export class Tab {
  client: BoardClient;
  history: History;
  connection: SimulatedConnection | null = null;
  readonly settled: SettledTransaction[] = [];
  readonly keptTexts: KeptText[] = [];
  /** What the person is told about changes that were too late. */
  readonly overruled: Overruled[] = [];
  readonly submitted = new Map<Id, Transaction>();
  /** What the person saw when making a change that waited for a connection. */
  readonly basesWithoutConnection = new Map<Id, Seq>();
  /** Transactions made by undo and redo, with what the person saw at that moment. */
  readonly undone = new Map<Id, Seq>();
  readonly redone = new Map<Id, Seq>();
  readonly #options: TabOptions;
  readonly #stored = new Map<Id, QueuedTransaction>();
  readonly #editors = new Map<Id, Y.Doc>();
  #isLive = false;

  constructor(options: TabOptions) {
    this.#options = options;
    this.client = createBoardClient(options);
    this.history = createHistory();
    this.#load([]);
  }

  /** The page is reloaded. Only what is stored in the browser remains. */
  reload(): void {
    this.loseConnection();
    this.#editors.clear();
    this.history = createHistory(this.history.serialize());
    this.client = createBoardClient(this.#options);
    this.#load([...this.#stored.values()]);
  }

  connect(instance: number): void {
    this.loseConnection();
    this.connection = this.#options.board.connect(instance, this.#options.person);
    this.connection.send({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      stand: this.client.stand,
    });
  }

  loseConnection(): void {
    this.connection?.close();
    this.connection = null;
    this.#isLive = false;
    this.client.connectionLost();
    this.#noteBases();
  }

  /** One gesture that undo takes back as a whole. */
  perform(operations: Operation[], onlyIf?: Id[]): void {
    const reverse = reverseOperations(operations, this.client);
    this.history.record({ ...reverse, selectBefore: [], selectAfter: [] });
    this.history.sentAs([this.submit(operations, [], { onlyIf })]);
  }

  submit(
    operations: Operation[],
    texts: OwnText[] = [],
    { onlyIf, step }: { onlyIf?: Id[] | undefined; step?: PendingStep | undefined } = {},
  ): Id {
    const id = this.#options.newId();
    const transaction: Transaction = { id, operations, ...(onlyIf !== undefined && { onlyIf }) };
    this.submitted.set(transaction.id, transaction);
    const { queued, outcome } = this.client.submit(transaction, texts, this.#isLive, step);
    this.#stored.set(transaction.id, queued);
    if (!this.#isLive) this.#noteBases();
    this.#take(outcome);
    this.#send();
    return transaction.id;
  }

  undo(): void {
    this.#revert(this.history.undo(this.client), this.undone);
  }

  redo(): void {
    this.#revert(this.history.redo(this.client), this.redone);
  }

  /** Changes the text as an editor does that stays open. */
  edit(object: Id, change: (fragment: Y.XmlFragment) => void): void {
    const doc = this.#editors.get(object) ?? this.#openEditor(object);
    if (doc === null) return;
    const updates: Uint8Array[] = [];
    const listen = (bytes: Uint8Array): void => {
      updates.push(bytes);
    };
    doc.on('update', listen);
    doc.transact(() => {
      change(textFragment(doc));
    });
    doc.off('update', listen);
    if (updates.length === 0) return;
    const generation = this.client.get(object)?.texts[field]?.generation ?? object;
    this.submit(
      updates.map((bytes) => ({ op: 'text', object, field, generation, update: bytes.toBase64() })),
      [{ object, field, content: readRichText(doc) }],
    );
  }

  closeEditor(object: Id): void {
    this.#editors.delete(object);
  }

  /** Handles the next message. `false` if none is on the way. */
  receive(): boolean {
    const message = this.connection?.deliverToBrowser() ?? null;
    if (message === null) return false;
    this.#handle(message);
    return true;
  }

  #handle(message: ServerMessage): void {
    if (message.type === 'reload') this.reload();
    else if (message.type === 'bye') this.loseConnection();
    else if (
      message.type === 'entries' ||
      message.type === 'results' ||
      message.type === 'catch_up'
    ) {
      this.#follow(message);
    }
    this.#send();
  }

  #follow(message: Extract<ServerMessage, { type: 'entries' | 'results' | 'catch_up' }>): void {
    const outcome = this.client.receive(message);
    this.#take(outcome);
    // An open editor knows its own changes already, it only needs those of others.
    for (const id of outcome.changed) this.#updateEditor(id);
    if (message.type === 'catch_up') this.#isLive = true;
  }

  #load(pending: readonly QueuedTransaction[]): void {
    this.#take(this.client.load(this.#options.board.document(), pending));
  }

  #noteBases(): void {
    for (const { transaction, base } of this.client.pending) {
      const isSaved = this.#options.board.results.has(transaction.id);
      if (!isSaved) this.basesWithoutConnection.set(transaction.id, base.seq);
    }
  }

  #send(): void {
    if (!this.#isLive) return;
    for (let batch = this.client.nextBatch(); batch !== null; batch = this.client.nextBatch()) {
      this.connection?.send({ type: 'transactions', transactions: batch });
    }
  }

  #take(outcome: Outcome): void {
    this.overruled.push(...outcome.overruled);
    for (const settled of outcome.settled) {
      this.#stored.delete(settled.transaction.id);
      this.history.settle(settled.transaction, settled.result, settled);
      this.settled.push(settled);
    }
    for (const queued of outcome.requeued) this.#stored.set(queued.transaction.id, queued);
    for (const kept of outcome.keptTexts) {
      this.keptTexts.push(kept);
      this.#editors.delete(kept.object);
    }
  }

  #revert(action: ReturnType<History['undo']>, transactions: Map<Id, Seq>): void {
    if (action?.type !== 'operations' || action.operations.length === 0) return;
    const { seq } = this.client.stand;
    transactions.set(this.submit(action.operations, [], { step: action.step }), seq);
  }

  #openEditor(object: Id): Y.Doc | null {
    const text = this.client.get(object)?.texts[field];
    if (text === undefined) return null;
    const doc = openTextDoc(text);
    // The random id of Yjs would make a failure impossible to repeat.
    doc.clientID = Number.parseInt(this.#options.newId().slice(-12), 16);
    this.#editors.set(object, doc);
    return doc;
  }

  #updateEditor(object: Id): void {
    const doc = this.#editors.get(object);
    if (doc === undefined) return;
    const text = this.client.get(object)?.texts[field];
    if (text === undefined) {
      this.#editors.delete(object);
      return;
    }
    for (const update of [text.state, ...(text.tail ?? [])]) {
      Y.applyUpdate(doc, Uint8Array.fromBase64(update));
    }
  }
}

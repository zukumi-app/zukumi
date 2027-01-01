import { acceptedResult, applyTransaction, extendChain } from './apply.ts';
import type { Id, Seq, Stand } from './base.ts';
import { limits } from './limits.ts';
import type { BoardObject, BoardState } from './objects.ts';
import type { AcceptedResult, Entry, SentTransaction } from './operations.ts';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from './protocol.ts';
import type { TextField } from './rich-text.ts';
import type { Right } from './rights.ts';
import type { TransactionRule } from './rules/rule.ts';
import { applyServerChange, type ServerOperation } from './server-change.ts';
import { Connection, type ConnectionOwner, type SimulatedPerson } from './simulated-connection.ts';
import { followEntries, yjsTextMerger } from './text/index.ts';

/** What all instances share: the database and the way to each other's browsers. */
export interface SharedBoard {
  readonly state: BoardState;
  readonly entries: readonly Entry[];
  readonly results: ReadonlyMap<Id, AcceptedResult>;
  readonly deleted: ReadonlyMap<Id, { seq: Seq; object: BoardObject }>;
  readonly rights: ReadonlyMap<Id, Right>;
  readonly removedTexts: Map<string, TextField>;
  readonly connections: readonly Connection[];
  readonly media: ReadonlySet<Id>;
  readonly serverTime: string;
  rulesFor: (actor: Id) => readonly TransactionRule[];
  entriesAfter: (seq: Seq) => Entry[];
  save: (
    state: BoardState,
    entry: Entry,
    result: AcceptedResult,
    deleted: readonly BoardObject[],
  ) => void;
}

/** Knows the board as far as it has read it, like one server process among several. */
export class Instance implements ConnectionOwner {
  readonly connections = new Set<Connection>();
  readonly #board: SharedBoard;
  #state: BoardState;

  constructor(board: SharedBoard) {
    this.#board = board;
    this.#state = board.state;
  }

  connect(id: Id, person: SimulatedPerson): Connection {
    const connection = new Connection(id, person, this);
    this.connections.add(connection);
    return connection;
  }

  synchronise(): void {
    this.#state = followEntries(this.#state, this.#board.entriesAfter(this.#state.seq));
    for (const connection of this.connections) this.#sendEntries(connection);
  }

  change(transaction: Id, operations: readonly ServerOperation[], shownAt?: string): Entry {
    this.synchronise();
    const { state, entry, deleted } = applyServerChange(this.#state, operations, {
      transaction,
      ...(shownAt !== undefined && { shownAt }),
    });
    this.#state = state;
    this.#board.save(state, entry, acceptedResult(entry, []), deleted);
    for (const connection of this.connections) this.#sendEntries(connection);
    return entry;
  }

  restart(): void {
    for (const connection of [...this.connections]) connection.close();
    this.reload();
  }

  reload(): void {
    this.#state = this.#board.state;
    for (const connection of this.connections) connection.askForReload();
  }

  handle(connection: Connection, message: ClientMessage): void {
    switch (message.type) {
      case 'hello':
        this.#welcome(connection, message.protocol, message.stand);
        break;
      case 'transactions':
        this.#save(connection, message.transactions);
        break;
      case 'presence':
        connection.presence = message.presence;
        this.#tellEveryone({
          type: 'presence',
          joined: [],
          changed: [{ connection: connection.id, presence: message.presence }],
          left: [],
        });
        break;
      case 'hand':
      case 'lower_hand':
      case 'reaction':
      case 'hidden_note':
      case 'summon':
        break;
    }
  }

  leave(connection: Connection): void {
    this.connections.delete(connection);
    if (connection.phase === 'new') return;
    this.#tellEveryone({
      type: 'presence',
      joined: [],
      changed: [],
      left: [connection.id],
    });
  }

  #welcome(connection: Connection, protocol: number, stand: Stand): void {
    if (protocol !== PROTOCOL_VERSION) {
      connection.sayBye('protocol_unsupported');
      return;
    }
    connection.phase = 'greeted';
    connection.push({
      type: 'welcome',
      protocol: PROTOCOL_VERSION,
      connection: connection.id,
      right: this.#rightOf(connection),
      serverTime: this.#board.serverTime,
      people: this.#board.connections
        .filter(({ phase }) => phase !== 'new')
        .map((each) => each.asPresent()),
      knowsSeen: true,
    });
    this.#bringUpToDate(connection, stand);
    this.#tellEveryone({
      type: 'presence',
      joined: [connection.asPresent()],
      changed: [],
      left: [],
    });
  }

  #bringUpToDate(connection: Connection, stand: Stand): void {
    this.synchronise();
    if (stand.epoch !== this.#state.epoch || stand.seq > this.#state.seq) {
      connection.askForReload();
      return;
    }
    connection.push({
      type: 'catch_up',
      stand: { epoch: this.#state.epoch, seq: this.#state.seq },
      objects: [...this.#state.objects.values()].filter((object) =>
        hasChangedAfter(object, stand.seq),
      ),
      deleted: [...this.#board.deleted.values()]
        .filter(({ seq }) => seq > stand.seq)
        .map(({ object }) => object.id),
    });
    connection.sentSeq = this.#state.seq;
  }

  #save(connection: Connection, transactions: readonly SentTransaction[]): void {
    this.synchronise();
    const chain = new Map<string, Seq>();
    const results = transactions.map((transaction) => {
      const saved = this.#board.results.get(transaction.id);
      if (saved !== undefined) {
        const entry = this.#board.entries.find(({ seq }) => seq === saved.seq);
        if (entry !== undefined) extendChain(chain, entry);
        return saved;
      }
      const applied = applyTransaction(this.#state, transaction, {
        right: this.#rightOf(connection),
        actor: connection.person.account,
        text: yjsTextMerger,
        deleted: new Map(
          [...this.#board.deleted].map(([id, { object }]): [Id, BoardObject] => [id, object]),
        ),
        deletedSeqs: new Map([...this.#board.deleted].map(([id, { seq }]) => [id, seq])),
        chain,
        rules: this.#board.rulesFor(connection.person.account),
        media: this.#board.media,
        accounts: new Set(this.#board.rights.keys()),
        removedTexts: this.#board.removedTexts,
        objectLimit: limits.objectsPerBoard,
      });
      if ('entry' in applied) {
        this.#state = applied.state;
        this.#board.save(applied.state, applied.entry, applied.result, applied.deleted);
        for (const [key, text] of applied.removedTexts) this.#board.removedTexts.set(key, text);
      }
      return applied.result;
    });
    for (const each of this.connections) this.#sendEntries(each);
    connection.push({ type: 'results', results });
  }

  #sendEntries(connection: Connection): void {
    if (connection.sentSeq === null || connection.sentSeq === this.#state.seq) return;
    connection.push({
      type: 'entries',
      entries: this.#board.entriesAfter(connection.sentSeq),
    });
    connection.sentSeq = this.#state.seq;
  }

  #rightOf({ person }: Connection): Right {
    return this.#board.rights.get(person.account) ?? 'none';
  }

  /** One message for all, as the real server encodes it only once. */
  #tellEveryone(message: ServerMessage): void {
    for (const each of this.#board.connections) {
      if (each.phase === 'greeted') each.push(message);
    }
  }
}

function hasChangedAfter(object: BoardObject, seq: Seq): boolean {
  return [object.createdSeq, ...Object.values(object.changedSeqs)].some((each) => each > seq);
}

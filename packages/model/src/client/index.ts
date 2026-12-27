import { applyEntryTo } from '../apply.ts';
import { type Id, type Seq, type Stand } from '../base.ts';
import { limits } from '../limits.ts';
import { type BoardDocument, type BoardObject } from '../objects.ts';
import {
  objectIdOf,
  type Operation,
  type Overruled,
  type RejectedResult,
  type Transaction,
  type TransactionResult,
} from '../operations.ts';
import {
  type CatchUpMessage,
  type ClientMessage,
  type EntriesMessage,
  type ResultsMessage,
} from '../protocol.ts';
import { plainText } from '../rich-text.ts';
import { isSameValue } from '../values.ts';
import { addSavedWrites } from '../writes.ts';
import { visibleObject, waitingChanges } from './layers.ts';
import { mergeOverruled, type KeptText, type Outcome, type SettledTransaction } from './outcome.ts';
import {
  hasCondition,
  isContainedIn,
  isTextOf,
  longestToSend,
  toSend,
  withOwnWrites,
  type OwnText,
  type QueuedTransaction,
} from './queue.ts';

/** What the person sees: the confirmed document with the own waiting changes on top. */
export interface DocumentView {
  readonly size: number;
  get(id: Id): BoardObject | undefined;
  ids(): Iterable<Id>;
}

export interface BoardClient extends DocumentView {
  readonly stand: Stand;
  /** Transactions without a result, in the order they were made. */
  readonly pending: readonly QueuedTransaction[];
  /** Starts over with a loaded document. Everything pending is sent again, conditionally. */
  load(document: BoardDocument, pending: readonly QueuedTransaction[]): Outcome;
  submit(
    transaction: Transaction,
    texts: OwnText[],
    online: boolean,
  ): { queued: QueuedTransaction; outcome: Outcome };
  /** Throws if messages are missing or out of order. Connecting again repairs that. */
  receive(message: EntriesMessage | CatchUpMessage | ResultsMessage): Outcome;
  /** Next message to send. `null` if nothing waits or a result has to arrive first. */
  nextBatch(): Transaction[] | null;
  /** Everything unconfirmed becomes conditional and is sent again. */
  connectionLost(): void;
  /** Shows what was held back until the given time of the server. */
  release(now: number): Outcome;
}

export function createBoardClient(options: { now(): number }): BoardClient {
  return new LayeredBoard(options);
}

interface Waiting {
  queued: QueuedTransaction;
  isSent: boolean;
  /** The confirmed document already contains it, only the result is missing. */
  isApplied: boolean;
  /** Grows in the order the changes were made. */
  readonly position: number;
}

interface Report {
  readonly changed: Set<Id>;
  /** What own transactions name. Mostly it looks the same once the server has confirmed them. */
  readonly touched: Set<Id>;
  readonly settled: SettledTransaction[];
  readonly requeued: Set<Waiting>;
  readonly overruled: Overruled[];
  readonly rejected: RejectedResult[];
  readonly keptTexts: KeptText[];
  held: Outcome['held'];
}

const emptyMessage: ClientMessage = { type: 'transactions', transactions: [] };
/** All of it is ASCII, so characters are bytes. */
const charactersPerBatch = limits.messageBytes - JSON.stringify(emptyMessage).length;

class LayeredBoard implements BoardClient {
  stand: Stand = { epoch: '', seq: 0 };
  readonly #clock: { now(): number };
  readonly #confirmed = new Map<Id, BoardObject>();
  /** Last confirmed version of deleted objects, to show a restored one at once. */
  readonly #deleted = new Map<Id, BoardObject>();
  readonly #visible = new Map<Id, BoardObject>();
  readonly #waiting = new Map<Id, Waiting>();
  /** Objects that keep looking as before until the given time of the server. */
  readonly #heldUntil = new Map<Id, number>();
  #nextPosition = 0;

  constructor(clock: { now(): number }) {
    this.#clock = clock;
  }

  get size(): number {
    return this.#visible.size;
  }

  get(id: Id): BoardObject | undefined {
    return this.#visible.get(id);
  }

  ids(): Iterable<Id> {
    return this.#visible.keys();
  }

  get pending(): readonly QueuedTransaction[] {
    return [...this.#waiting.values()].map(({ queued }) => queued);
  }

  load(document: BoardDocument, pending: readonly QueuedTransaction[]): Outcome {
    const report = newReport(this.#visible.keys());
    this.#confirmed.clear();
    this.#deleted.clear();
    this.#waiting.clear();
    this.#heldUntil.clear();
    this.stand = { epoch: document.epoch, seq: document.seq };
    for (const object of document.objects) {
      this.#confirmed.set(object.id, object);
      report.changed.add(object.id);
    }
    for (const queued of pending) this.#wait({ ...queued, conditional: true }, report);
    return this.#finish(report);
  }

  submit(
    transaction: Transaction,
    texts: OwnText[],
    online: boolean,
  ): { queued: QueuedTransaction; outcome: Outcome } {
    const queued: QueuedTransaction = {
      transaction,
      base: this.stand,
      createdAt: this.#clock.now(),
      texts,
      conditional: !online || hasCondition(transaction),
      own: {},
    };
    const report = newReport();
    this.#wait(queued, report);
    return { queued, outcome: this.#finish(report) };
  }

  receive(message: EntriesMessage | CatchUpMessage | ResultsMessage): Outcome {
    const report = newReport();
    switch (message.type) {
      case 'entries':
        this.#receiveEntries(message, report);
        break;
      case 'catch_up':
        this.#catchUp(message, report);
        break;
      case 'results':
        this.#receiveResults(message, report);
        break;
    }
    return this.#finish(report);
  }

  nextBatch(): Transaction[] | null {
    const waiting = [...this.#waiting.values()];
    const isAwaitingResults = waiting.some(({ isSent }) => isSent);
    const beingDeleted = new Set<Id>();
    const batch: Transaction[] = [];
    // Every transaction but the first one brings a comma along.
    let characters = -1;
    for (const item of waiting) {
      const { operations } = item.queued.transaction;
      // Whether there is anything to bring back depends on who was faster with the deletion.
      if (operations.some(({ op, object }) => op === 'restore' && beingDeleted.has(object))) break;
      for (const { op, object } of operations) if (op === 'delete') beingDeleted.add(object);
      if (item.isSent) continue;
      if (batch.length === limits.transactionsPerMessage) break;
      // Its conditions depend on the results of everything sent before.
      if (item.queued.conditional && isAwaitingResults) break;
      const transaction = toSend(item.queued);
      characters += JSON.stringify(transaction).length + 1;
      if (batch.length > 0 && characters > charactersPerBatch) break;
      batch.push(transaction);
      item.isSent = true;
    }
    return batch.length > 0 ? batch : null;
  }

  connectionLost(): void {
    for (const item of this.#waiting.values()) {
      item.isSent = false;
      item.queued = { ...item.queued, conditional: true };
    }
  }

  release(now: number): Outcome {
    const report = newReport();
    for (const [id, until] of this.#heldUntil) {
      if (until <= now) this.#unhold(id, report);
    }
    return this.#finish(report);
  }

  /** Refuses at once what no message could ever carry. It would block everything behind it. */
  #wait(queued: QueuedTransaction, report: Report): void {
    const { transaction } = queued;
    const position = this.#nextPosition;
    this.#nextPosition += 1;
    this.#waiting.set(transaction.id, { queued, isSent: false, isApplied: false, position });
    touch(report, transaction);
    if (longestToSend(queued) > charactersPerBatch) {
      const reason = 'limit_reached';
      this.#settle({ transaction: transaction.id, status: 'rejected', reason }, new Map(), report);
    }
  }

  #receiveEntries({ entries }: EntriesMessage, report: Report): void {
    const news = entries.filter(({ seq }) => seq > this.stand.seq);
    if (news.some(({ seq }, index) => seq !== this.stand.seq + 1 + index)) {
      throw new Error('Entries are missing');
    }
    for (const entry of news) {
      const ids = entry.operations.map(objectIdOf);
      const own = this.#waiting.get(entry.transaction);
      for (const id of ids) (own === undefined ? report.changed : report.touched).add(id);
      if (entry.shownAt !== undefined) this.#hold(ids, entry.shownAt, report);
      applyEntryTo(
        {
          get: (id) => this.#confirmed.get(id),
          set: (id, object) => this.#confirmed.set(id, object),
          delete: (id) => {
            this.#delete(id);
          },
        },
        entry,
      );
      this.stand = { epoch: this.stand.epoch, seq: entry.seq };
      if (own !== undefined) {
        own.isApplied = true;
        touch(report, own.queued.transaction);
      }
    }
  }

  #catchUp({ stand, objects, deleted }: CatchUpMessage, report: Report): void {
    if (stand.epoch !== this.stand.epoch || stand.seq < this.stand.seq) {
      throw new Error('The answer belongs to a different stand');
    }
    this.stand = stand;
    // The server only answers when everybody may see what it says.
    for (const id of this.#heldUntil.keys()) this.#unhold(id, report);
    for (const object of objects) {
      this.#confirmed.set(object.id, object);
      report.changed.add(object.id);
    }
    for (const id of deleted) {
      this.#delete(id);
      report.changed.add(id);
    }
  }

  #hold(ids: readonly Id[], until: string, report: Report): void {
    for (const id of ids) this.#heldUntil.set(id, Date.parse(until));
    report.held = { until, ids: new Set([...(report.held?.ids ?? []), ...ids]) };
  }

  #unhold(id: Id, report: Report): void {
    this.#heldUntil.delete(id);
    report.changed.add(id);
  }

  #delete(id: Id): void {
    const object = this.#confirmed.get(id);
    if (object !== undefined) this.#deleted.set(id, object);
    this.#confirmed.delete(id);
  }

  #receiveResults({ results }: ResultsMessage, report: Report): void {
    const known = results.filter(({ transaction }) => this.#waiting.has(transaction));
    if (known.some((result) => result.status === 'accepted' && result.seq > this.stand.seq)) {
      throw new Error('A result has arrived before its entry');
    }
    const saved = new Map<string, Seq>();
    for (const result of known) this.#settle(result, saved, report);
    for (const item of this.#waiting.values()) {
      this.#replace(item, withOwnWrites(item.queued, saved), report);
    }
  }

  #settle(result: TransactionResult, saved: Map<string, Seq>, report: Report): void {
    const item = this.#waiting.get(result.transaction);
    // An earlier result of the same message may have removed it.
    if (item === undefined) return;
    const { transaction, texts } = item.queued;
    this.#remove(item, result, report);
    for (const id of deletionsWithoutEffect(transaction, result)) {
      this.#giveUpRestoration(item, id, report);
    }
    if (result.status === 'rejected') {
      report.rejected.push(result);
      for (const text of texts) this.#giveUpText(item, text, result.reason, report);
      return;
    }
    const tidied = new Set(
      transaction.operations.flatMap((operation) =>
        operation.op === 'delete' && operation.onlyIfBlank === true ? [operation.object] : [],
      ),
    );
    // Nobody has asked for such a deletion, so nobody misses it.
    report.overruled.push(...result.overruled.filter(({ object }) => !tidied.has(object)));
    for (const { object, field, cause } of result.overruled) {
      if (field !== undefined) this.#giveUpText(item, { object, field }, cause, report);
    }
    addSavedWrites(saved, transaction.operations, result);
  }

  #remove(item: Waiting, result: TransactionResult, report: Report): void {
    const { transaction } = item.queued;
    this.#waiting.delete(transaction.id);
    report.settled.push({ transaction, result });
    touch(report, transaction);
  }

  #replace(item: Waiting, queued: QueuedTransaction, report: Report): void {
    if (queued === item.queued) return;
    item.queued = queued;
    report.requeued.add(item);
  }

  /**
   * Keeps what the person has written in a field and sends nothing more for it: later updates build
   * on one the server does not have. Usually the newest text contains the others. After somebody has
   * replaced the text as a whole it does not.
   */
  #giveUpText(
    refused: Waiting,
    { object, field }: Pick<OwnText, 'object' | 'field'>,
    cause: KeptText['cause'],
    report: Report,
  ): void {
    const later = this.#laterThan(refused);
    const own = [refused, ...later]
      .flatMap(({ queued }) => queued.texts)
      .filter((text) => isTextOf(text, object, field));
    for (const [index, text] of own.entries()) {
      const isRepeated = own.slice(index + 1).some((next) => isContainedIn(text, next));
      if (isRepeated || plainText(text.content) === '') continue;
      report.keptTexts.push({ ...text, cause, at: this.#clock.now() });
    }
    for (const item of later) {
      const { queued, isSent } = item;
      if (!queued.texts.some((text) => isTextOf(text, object, field))) continue;
      const texts = queued.texts.filter((text) => !isTextOf(text, object, field));
      const operations = queued.transaction.operations.filter(
        (each) => isSent || each.op !== 'text' || each.object !== object || each.field !== field,
      );
      this.#shorten(
        item,
        { texts, operations },
        { reason: 'text_base_missing', object, field },
        report,
      );
    }
  }

  /** The own deletion had no effect, so nothing is left to bring back until the next own one. */
  #giveUpRestoration(refused: Waiting, id: Id, report: Report): void {
    const isOn = (op: Operation['op'], each: Operation): boolean =>
      each.op === op && each.object === id;
    for (const item of this.#laterThan(refused)) {
      const { texts, transaction } = item.queued;
      if (transaction.operations.some((each) => isOn('delete', each))) return;
      if (!transaction.operations.some((each) => isOn('restore', each))) continue;
      const operations = transaction.operations.filter((each) => !isOn('restore', each));
      this.#shorten(item, { texts, operations }, { reason: 'invalid', object: id }, report);
    }
  }

  #laterThan({ position }: Waiting): Waiting[] {
    return [...this.#waiting.values()].filter((item) => item.position > position);
  }

  /** Takes parts out of a waiting transaction. If nothing is left, it ends without being sent. */
  #shorten(
    item: Waiting,
    { texts, operations }: { texts: OwnText[]; operations: Operation[] },
    refusal: Omit<RejectedResult, 'transaction' | 'status'>,
    report: Report,
  ): void {
    const { id } = item.queued.transaction;
    touch(report, item.queued.transaction);
    if (operations.length === 0) {
      this.#remove(item, { transaction: id, status: 'rejected', ...refusal }, report);
    } else {
      const transaction = { ...item.queued.transaction, operations };
      this.#replace(item, { ...item.queued, texts, transaction }, report);
    }
  }

  #finish(report: Report): Outcome {
    const { changed } = report;
    const concerned = new Set([...changed, ...report.touched]);
    for (const id of this.#heldUntil.keys()) {
      changed.delete(id);
      concerned.delete(id);
    }
    const queue = [...this.#waiting.values()].filter(({ isApplied }) => !isApplied);
    const changes = waitingChanges(
      queue.map(({ queued }) => queued),
      concerned,
    );
    for (const id of concerned) {
      const object = visibleObject(
        this.#confirmed.get(id),
        this.#deleted.get(id),
        changes.get(id) ?? [],
      );
      if (!changed.has(id) && !looksSame(this.#visible.get(id), object)) changed.add(id);
      if (object === undefined) this.#visible.delete(id);
      else this.#visible.set(id, object);
    }
    return {
      changed,
      settled: report.settled,
      requeued: [...report.requeued]
        .map(({ queued }) => queued)
        .filter(({ transaction }) => this.#waiting.has(transaction.id)),
      overruled: mergeOverruled(report.overruled),
      rejected: report.rejected,
      keptTexts: report.keptTexts,
      held: report.held,
    };
  }
}

/** Objects the transaction wanted to delete, but someone else was faster or it was refused. */
function deletionsWithoutEffect({ operations }: Transaction, result: TransactionResult): Id[] {
  const deleted = operations.flatMap(({ op, object }) => (op === 'delete' ? [object] : []));
  if (result.status === 'rejected') return deleted;
  const overruled = new Set(
    result.overruled.flatMap(({ object, props, field }) =>
      props === undefined && field === undefined ? [object] : [],
    ),
  );
  return deleted.filter((id) => overruled.has(id));
}

function newReport(changed: Iterable<Id> = []): Report {
  return {
    changed: new Set(changed),
    touched: new Set(),
    settled: [],
    requeued: new Set(),
    overruled: [],
    rejected: [],
    keptTexts: [],
    held: null,
  };
}

function touch(report: Report, { operations }: Transaction): void {
  for (const { object } of operations) report.touched.add(object);
}

/** Whether two versions differ at most in the numbers of their changes. */
function looksSame(before: BoardObject | undefined, after: BoardObject | undefined): boolean {
  const numbers = { createdSeq: 0, changedSeqs: {} };
  return before === undefined || after === undefined
    ? before === after
    : isSameValue({ ...before, ...numbers }, { ...after, ...numbers });
}

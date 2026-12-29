import {
  emptyTextField,
  limits,
  needsDecision,
  type DocumentView,
  type Id,
  type Point,
  type SentOperation,
  type QueuedTransaction,
  type TransactionResult,
} from '@zukumi/model';
import { newNote } from './adoption';
import type { QueueChange } from './queue-storage';
import type { SafeKeeping } from './safe-keeping';
import type { Gesture, SessionState } from './session-contract';
import type { SessionStatus } from './session-status';

/** Before the server refuses them, so that nothing is on its way when the time ends. */
const lastMomentMs = limits.lateFromRoundMs - 60_000;

export interface LeftWorkPorts {
  readonly view: DocumentView;
  readonly status: SessionStatus;
  readonly keeping: SafeKeeping;
  newId: () => Id;
  mayEdit: () => boolean;
  hasStopped: () => boolean;
  textTools: () => Promise<unknown>;
  perform: (gesture: Gesture, replaced: QueueChange) => void;
}

/** What makes a note or writes in one, so a hidden note could take over its text. */
const isWriting = ({ op }: SentOperation): boolean =>
  op === 'create' || op === 'convert' || op === 'text';

const isLocked = (answer: TransactionResult | undefined): boolean =>
  answer?.status === 'rejected' && answer.reason === 'locked_by_round';

const isSaved = (answer: TransactionResult | undefined): boolean =>
  answer?.status === 'accepted' && answer.overruled.length === 0;

/**
 * What was to appear without a name and no longer can by itself, with everything done to the same
 * objects since. All of it names the round it was made in, so that the person is told.
 */
function withoutName(
  waiting: readonly QueuedTransaction[],
  needsPerson: (queued: QueuedTransaction) => boolean,
): QueuedTransaction[] {
  const origins = new Map<Id, Id>();
  return waiting.flatMap((queued) => {
    const { operations, unnamedBy } = queued.transaction;
    if (unnamedBy !== undefined && needsPerson(queued)) {
      for (const { object } of operations.filter(isWriting)) origins.set(object, unnamedBy);
    }
    const origin = operations.flatMap(({ object }) => origins.get(object) ?? [])[0];
    if (origin === undefined) return [];
    if (unnamedBy !== undefined) return [queued];
    return [{ ...queued, transaction: { ...queued.transaction, unnamedBy: origin } }];
  });
}

/** Changes and texts that have waited in this browser until the person decides about them. */
export class LeftWork {
  readonly #ports: LeftWorkPorts;
  readonly #renamed = new Map<Id, Id>();

  constructor(ports: LeftWorkPorts) {
    this.#ports = ports;
  }

  /** Leaves to the person what is too old to be sent, and names it. */
  setAside(waiting: readonly QueuedTransaction[], epoch: Id): ReadonlySet<Id> {
    const now = Date.now();
    const unnamed = withoutName(
      waiting,
      (item) => now - item.createdAt >= lastMomentMs || needsDecision(item, epoch, now),
    );
    const marked = unnamed.filter((item) => !waiting.includes(item));
    if (marked.length > 0) this.#ports.keeping.store({ put: marked });
    const byId = new Map(unnamed.map((item) => [item.transaction.id, item]));
    return this.#ask(
      waiting.flatMap(
        (item) => byId.get(item.transaction.id) ?? (needsDecision(item, epoch, now) ? item : []),
      ),
    );
  }

  /**
   * The same for what a round has refused. It must not go on hidden, because that round may show
   * names.
   */
  setAsideRefused(
    waiting: readonly QueuedTransaction[],
    results: readonly TransactionResult[],
    hidingRound: Id | null,
  ): ReadonlySet<Id> {
    const answers = new Map(results.map((result) => [result.transaction, result]));
    const refused = withoutName(
      waiting,
      ({ transaction: { id, unnamedBy } }) =>
        unnamedBy !== hidingRound && isLocked(answers.get(id)),
    ).filter(({ transaction }) => !isSaved(answers.get(transaction.id)));
    const ids = refused.map(({ transaction }) => transaction.id);
    if (ids.length === 0) return new Set();
    // The server repeats its answer to an id it knows, and may have dropped the text under this one.
    const renewed = refused.map((queued) => ({
      ...queued,
      transaction: { ...queued.transaction, id: this.#ports.newId() },
    }));
    this.#ports.keeping.store({ put: renewed, remove: ids });
    this.#ask(renewed);
    return new Set(ids);
  }

  #ask(waiting: readonly QueuedTransaction[]): ReadonlySet<Id> {
    const { undecided } = this.#ports.status.state;
    const known = new Set(undecided.map(({ transaction }) => transaction.id));
    const added = waiting.filter(({ transaction }) => !known.has(transaction.id));
    this.#ports.status.update({ undecided: [...undecided, ...added] });
    return new Set(waiting.map(({ transaction }) => transaction.id));
  }

  /** Applies an old change to the board of today. Loads the text format only when it is needed. */
  async adopt(transaction: Id, place: Point): Promise<void> {
    // Loaded together with what undo needs for the texts.
    const [{ textUpdateFrom }, { adopt }] = await Promise.all([
      import('@zukumi/model/text'),
      import('./old-change'),
      this.#ports.textTools(),
    ]);
    const queued = this.#ports.status.state.undecided.find(
      (item) => item.transaction.id === transaction,
    );
    if (queued === undefined || !this.#ports.mayEdit()) return;
    const { operations, texts, contents } = adopt(queued, {
      view: this.#ports.view,
      renamed: this.#renamed,
      place,
      newId: () => this.#ports.newId(),
      textUpdate: textUpdateFrom,
    });
    if (operations.length === 0) {
      this.discard(transaction);
      return;
    }
    const without = (): readonly QueuedTransaction[] =>
      this.#ports.status.state.undecided.filter((item) => item !== queued);
    this.#ports.status.update({ undecided: without() });
    this.#replaceStored({ operations, texts, contents }, { remove: [transaction] }, () => {
      this.#ports.status.update({ undecided: [...without(), queued] });
    });
  }

  /**
   * Puts something on the board that has waited in this browser. It only goes from there together with
   * the new change being stored, and is offered again if that fails.
   */
  #replaceStored(gesture: Gesture, replaced: QueueChange, offerAgain: () => void): void {
    this.#ports.perform(gesture, replaced);
    void this.#ports.keeping.stored.then((isStored) => {
      if (!isStored && !this.#ports.hasStopped()) offerAgain();
    });
  }

  discard(transaction: Id): void {
    const undecided = this.#ports.status.state.undecided.filter(
      (item) => item.transaction.id !== transaction,
    );
    this.#ports.status.update({ undecided });
    this.#ports.keeping.store({ remove: [transaction] });
  }

  /** Puts a kept text back on the board as a new note. */
  async insertText(id: Id, place: Point): Promise<void> {
    const { textUpdateFrom } = await import('@zukumi/model/text');
    const kept = this.#ports.status.state.keptTexts.find((text) => text.id === id);
    // Without the right nothing would be saved, and forgetting the text would lose it.
    if (kept === undefined || !this.#ports.mayEdit()) return;
    const object = this.#ports.newId();
    const update = textUpdateFrom(kept.content, emptyTextField(object));
    const without = (): SessionState['keptTexts'] =>
      this.#ports.status.state.keptTexts.filter((text) => text.id !== id);
    this.#ports.status.update({ keptTexts: without() });
    const gesture: Gesture = {
      operations: [
        newNote(object, place, this.#ports.view),
        { op: 'text', object, field: 'text', generation: object, update },
      ],
      texts: [{ object, field: 'text', content: kept.content }],
      selectAfter: [object],
    };
    this.#replaceStored(gesture, { forget: [id] }, () => {
      this.#ports.status.update({ keptTexts: [...without(), kept] });
    });
  }
}

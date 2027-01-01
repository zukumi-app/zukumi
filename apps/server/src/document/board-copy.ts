import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import {
  acceptedResult,
  applyServerChange,
  veiledSince,
  type BoardState,
  type CatchUpMessage,
  type Entry,
  type Id,
  type Seq,
  type ServerOperation,
  type Stand,
  type SentTransaction,
  type TransactionResult,
  type TransactionRule,
} from '@zukumi/model';
import { followEntries } from '@zukumi/model/text';
import { DatabaseError } from 'pg';
import type { BoardAccess } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { describeError } from '../log.ts';
import type { Metrics } from '../metrics/metrics.ts';
import { commentersOf } from '../talk/comment-store.ts';
import {
  applySubmissions,
  idsGettingEntries,
  idsNamedAs,
  peopleGivenWork,
  idsNeedingDeletedObjects,
  idsUnlessDiscussed,
  type AppliedSubmissions,
  type Submission,
} from './apply-submissions.ts';
import {
  deletedObjects,
  entriesAfter,
  formerIds,
  lockBoard,
  objectLimitOf,
  picturesOf,
  removedTextsOf,
  saveChanges,
  savedTransactions,
  saveSnapshot,
  type BoardChanges,
  type LoadedBoard,
} from './document-store.ts';
import type { AfterSaving, EntryObserver } from './entry-observer.ts';
import { loadRules, type TransactionGuard } from './guards.ts';
import type { HeldChanges } from './held-changes.ts';
import { WriteQueue } from './write-queue.ts';

export interface CopyContext {
  readonly database: Database;
  readonly access: BoardAccess;
  readonly clock: Clock;
  readonly metrics: Metrics;
  readonly guards: readonly TransactionGuard[];
  readonly observers: readonly EntryObserver[];
  /** Tells the other instances about new entries. */
  announce: (seq: Seq) => void;
}

type EntryListener = (entries: readonly Entry[]) => void;

/** What the server wants to change. Without operations nothing is saved. */
export interface ServerDecision<T> {
  readonly operations: readonly ServerOperation[];
  /** From when everybody may see the change, if that is later than saving it. */
  readonly shownAt?: Date;
  /** Id of the change, for requests that somebody may repeat. */
  readonly transaction?: Id;
  /** Deleted objects that are kept elsewhere, so that nobody can bring them back. */
  readonly withheld?: ReadonlySet<Id>;
  readonly result: T;
  /** Right after saving, before anybody learns about the change. */
  readonly onSaved?: () => void;
  /** After everybody on this instance has learnt about it, before all others do. */
  readonly onShownHere?: () => void;
}

/**
 * Decides on the latest state, under the lock of the board. It must not ask for the contents of the
 * board in any other way, because reading them waits for this change. The last function tells whether
 * a change of an object is still held back, because another one would arrive before it.
 */
export type Decide<T> = (
  state: BoardState,
  transaction: Database,
  isHeld: (object: Id) => boolean,
) => Promise<ServerDecision<T>>;

export interface BoardContents {
  readonly state: BoardState;
  /** Difference between an older stand and now. It never tells what happened in between. */
  catchUp: (stand: Stand) => CatchUpMessage | { type: 'reload' };
}

interface Written extends Pick<ServerDecision<unknown>, 'onSaved' | 'onShownHere'> {
  readonly state: BoardState;
  readonly changes: BoardChanges;
  readonly actors: ReadonlyMap<Seq, Id>;
  readonly unnamed: ReadonlySet<Seq>;
}

/** The search has to find new contents within a minute, which includes the wait for the next look. */
const snapshotIntervalMs = 45_000;
/** While one step is calculated, nobody else on this instance gets an answer. */
const longestStepMs = 50;

/**
 * Copy of one board in the memory of this instance. The database orders all changes. The copy follows
 * it entry by entry, and everything that moves it forward runs one after the other.
 */
export class BoardCopy {
  private readonly logger = new Logger(BoardCopy.name);
  private state: BoardState;
  private readonly deletedSeqs: Map<Id, Seq>;
  private readonly forgottenSeq: Seq;
  private snapshotSeq: Seq;
  private snapshotAt: number;
  private readonly held: HeldChanges;
  private runningSnapshot: Promise<void> | null = null;
  private lane: Promise<unknown> = Promise.resolve();
  private queuedRefresh: Promise<void> | null = null;
  private readonly queue = new WriteQueue();
  private readonly listeners = new Set<EntryListener>();

  private readonly board: Id;
  private readonly context: CopyContext;

  constructor(board: Id, loaded: LoadedBoard, context: CopyContext) {
    this.board = board;
    this.context = context;

    this.state = loaded.state;
    this.deletedSeqs = new Map(loaded.deleted);
    this.forgottenSeq = loaded.forgottenSeq;
    this.snapshotSeq = loaded.snapshotSeq;
    this.snapshotAt = context.clock.now().getTime();
    this.held = loaded.held;
  }

  get seq(): Seq {
    return this.state.seq;
  }

  get isInUse(): boolean {
    return this.listeners.size > 0;
  }

  /**
   * The only way to the contents. It waits until everybody may see all of them and hands them over
   * without any further delay, so that nobody misses an entry.
   */
  async read<T>(use: (contents: BoardContents) => T): Promise<T> {
    await this.refresh();
    const { clock } = this.context;
    // Another change may be held back meanwhile.
    for (let rest = this.held.restAt(clock.now()); rest > 0; rest = this.held.restAt(clock.now())) {
      await wait(rest);
    }
    return use({ state: this.state, catchUp: (stand) => this.catchUp(stand) });
  }

  /** Those of the ids that belong to an object. It tells nothing about them and does not wait. */
  async existing(ids: readonly Id[]): Promise<ReadonlySet<Id>> {
    await this.refresh();
    return new Set(ids.filter((id) => this.state.objects.has(id)));
  }

  /** Number of objects as far as this instance knows. It does not wait either. */
  get size(): number {
    return this.state.objects.size;
  }

  /** The objects as far as this instance knows. Only for decisions that tell nobody about them. */
  get known(): BoardState['objects'] {
    return this.state.objects;
  }

  /** Whether the object has left the board, deleted or hidden. */
  isGone(object: Id): boolean {
    return this.deletedSeqs.has(object);
  }

  /** Reports every new entry once and in order. Returns the function that ends it. */
  listen(listener: EntryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private catchUp(stand: Stand): CatchUpMessage | { type: 'reload' } {
    const { epoch, seq, objects } = this.state;
    const oldest = Math.max(this.forgottenSeq, veiledSince(this.state));
    const isKnown = stand.epoch === epoch && stand.seq <= seq && stand.seq >= oldest;
    if (!isKnown) return { type: 'reload' };
    const isNew = (change: Seq): boolean => change > stand.seq;
    return {
      type: 'catch_up',
      stand: { epoch, seq },
      objects: [...objects.values()].filter(
        ({ createdSeq, changedSeqs }) =>
          isNew(createdSeq) || Object.values(changedSeqs).some(isNew),
      ),
      deleted: [...this.deletedSeqs].filter(([, change]) => isNew(change)).map(([id]) => id),
    };
  }

  /** Reads entries that other instances have written. */
  refresh(): Promise<void> {
    this.queuedRefresh ??= this.enqueue(async () => {
      this.queuedRefresh = null;
      const entries = await entriesAfter(this.context.database, this.board, this.state.seq);
      this.take(followEntries(this.state, entries), entries);
    });
    return this.queuedRefresh;
  }

  /** A change by the server itself. */
  change<T>(decide: Decide<T>): Promise<T> {
    return this.enqueue(async () => {
      const { result } = await this.save(async (state, transaction) => {
        const now = this.context.clock.now();
        const decision = await decide(state, transaction, (object) => this.held.holds(object, now));
        const written = { ...decision, ...changeOf(state, decision) };
        return { ...written, actors: new Map<Seq, Id>(), unnamed: new Set<Seq>() };
      });
      return result;
    });
  }

  /** Writes at once if nobody writes. Otherwise everything that arrives meanwhile goes together. */
  async submit(actor: Id, transactions: readonly SentTransaction[]): Promise<TransactionResult[]> {
    const receivedAt = performance.now();
    if (this.queue.isEmpty) void this.enqueue(() => this.writeStep());
    const results = await this.queue.add(actor, transactions);
    const { rejections, saving } = this.context.metrics;
    saving.observe(performance.now() - receivedAt);
    for (const result of results) {
      if (result.status === 'rejected') rejections.add({ reason: result.reason });
    }
    return results;
  }

  /**
   * Answers people who may not write, without the lock that others need. What was saved while they
   * still had the right stays confirmed.
   */
  async refuse(transactions: readonly SentTransaction[]): Promise<TransactionResult[]> {
    const { database, metrics } = this.context;
    const ids = transactions.map(({ id }) => id);
    const saved = await savedTransactions(database, this.board, ids);
    // Nobody may get a result before the entry it belongs to.
    if ([...saved.values()].some(({ entry }) => entry.seq > this.seq)) await this.refresh();
    return ids.map((transaction) => {
      const result = saved.get(transaction)?.result;
      if (result !== undefined) return result;
      metrics.rejections.add({ reason: 'forbidden' });
      return { transaction, status: 'rejected', reason: 'forbidden' };
    });
  }

  /** Resolves when nothing waits to be written any more. */
  async settled(): Promise<void> {
    while (!this.queue.isEmpty) await this.lane;
    await this.lane;
  }

  get needsSnapshot(): boolean {
    return (
      this.state.seq > this.snapshotSeq &&
      this.context.clock.now().getTime() - this.snapshotAt >= snapshotIntervalMs
    );
  }

  saveSnapshot(): Promise<void> {
    this.runningSnapshot ??= this.writeSnapshot().finally(() => {
      this.runningSnapshot = null;
    });
    return this.runningSnapshot;
  }

  private async writeSnapshot(): Promise<void> {
    const { state } = this;
    const now = this.context.clock.now();
    // Whoever loads the snapshot could not tell that a part of it has to wait.
    if (state.seq === this.snapshotSeq || this.held.restAt(now) > 0) return;
    await saveSnapshot(this.context.database, this.board, state, now);
    this.snapshotSeq = state.seq;
    this.snapshotAt = now.getTime();
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.lane.then(task);
    // A failure belongs to the caller and must not stop the tasks behind it.
    this.lane = result.catch(() => undefined);
    return result;
  }

  /** Saves one step and lets others use the lock and the process before the next. */
  private async writeStep(): Promise<void> {
    const step = this.queue.nextStep();
    try {
      this.queue.advance(
        await this.save((state, transaction) => this.apply(step, state, transaction)),
      );
    } catch (error) {
      if (isRefusedContent(error)) {
        const transaction = this.queue.refuse(step);
        const details = { transaction, ...describeError(error) };
        if (transaction !== null) this.logger.error('content refused by the database', details);
      } else {
        this.queue.abandon(step, error);
      }
    }
    if (!this.queue.isEmpty) void this.enqueue(() => this.writeStep());
  }

  private async apply(
    submissions: readonly Submission[],
    state: BoardState,
    transaction: Database,
  ): Promise<AppliedSubmissions> {
    const { access, clock, guards } = this.context;
    const actors = [...new Set(submissions.map(({ actor }) => actor))];
    const heldRule = this.held.ruleAt(clock.now());
    const all = submissions.flatMap(({ transactions }) => transactions);
    const rounds = [...new Set(all.flatMap(({ unnamedBy }) => unnamedBy ?? []))];
    const rules = await loadRules(guards, this.board, { actors, rounds }, transaction);
    const ids = all.map(({ id }) => id);
    const needed = idsNeedingDeletedObjects(submissions);
    const deleted = await deletedObjects(transaction, this.board, needed);
    const former = await formerIds(transaction, this.board, needed);
    // Hidden ones as well, but without telling anything about them.
    const keepIdsFree: TransactionRule = ({ object }) =>
      former.has(object) && !deleted.has(object) ? 'id_taken' : null;
    const named = [...peopleGivenWork(submissions), ...idsNamedAs('person', submissions)];
    const rights = await access.rightsOf(this.board, [...actors, ...named], transaction);
    const withAccess = [...rights].filter(([, { right }]) => right !== 'none');
    const knowledge = {
      rights: new Map([...rights].map(([actor, { right }]) => [actor, right])),
      saved: await savedTransactions(transaction, this.board, ids),
      deleted: new Map([...deleted].map(([id, { object }]) => [id, object])),
      deletedSeqs: new Map([...deleted].map(([id, { seq }]) => [id, seq])),
      rulesFor: (actor: Id) => [heldRule, keepIdsFree, ...rules.rulesFor(actor)],
      isUnnamed: rules.isUnnamed,
      unnamedRounds: rules.unnamedRounds,
      media: await picturesOf(transaction, this.board, idsNamedAs('media', submissions)),
      accounts: new Set(withAccess.map(([person]) => person)),
      removedTexts: await removedTextsOf(transaction, this.board, idsGettingEntries(submissions)),
      commenters: await commentersOf(transaction, this.board, idsUnlessDiscussed(submissions)),
      objectLimit: (await objectLimitOf(transaction, this.board)) - rules.reservedObjects,
    };
    const endsAt = performance.now() + longestStepMs;
    const applied = applySubmissions(
      state,
      submissions,
      knowledge,
      () => performance.now() < endsAt,
    );
    for (const { transaction: id, error } of applied.failures) {
      this.logger.error('transaction not applied', { transaction: id, ...describeError(error) });
    }
    return applied;
  }

  /** Everybody learns about the entries before the caller goes on. */
  private async save<T extends Written>(
    decide: (state: BoardState, transaction: Database) => Promise<T>,
  ): Promise<T> {
    const { database, clock, metrics, observers } = this.context;
    let lockedAt = 0;
    const done = await database.transaction().execute(async (transaction) => {
      const startedAt = performance.now();
      const seq = await lockBoard(transaction, this.board);
      lockedAt = performance.now();
      metrics.lockWait.observe(lockedAt - startedAt);

      const missed =
        seq > this.state.seq ? await entriesAfter(transaction, this.board, this.state.seq) : [];
      this.held.add(missed);
      const before = followEntries(this.state, missed);
      const written = await decide(before, transaction);
      const followUps: AfterSaving[] = [];
      if (written.changes.saved.length > 0) {
        await saveChanges(transaction, this.board, written.changes, clock.now());
        const entries = written.changes.saved.map(({ entry }) => entry);
        const { actors, unnamed } = written;
        const saved = { board: this.board, entries, before, actors, unnamed };
        for (const observer of observers) {
          const followUp = await observer.saved(saved, transaction);
          if (followUp !== null) followUps.push(followUp);
        }
      }
      return { missed, written, followUps };
    });
    metrics.lockHeld.observe(performance.now() - lockedAt);
    const { missed, written, followUps } = done;
    const { state, changes, onSaved, onShownHere } = written;
    onSaved?.();
    this.take(state, [...missed, ...changes.saved.map(({ entry }) => entry)]);
    onShownHere?.();
    if (changes.saved.length > 0) this.context.announce(state.seq);
    for (const followUp of followUps) followUp();
    return written;
  }

  private take(state: BoardState, entries: readonly Entry[]): void {
    this.state = state;
    if (entries.length === 0) return;
    this.held.add(entries);
    for (const { seq, operations } of entries) {
      for (const operation of operations) {
        if (operation.op === 'delete') this.deletedSeqs.set(operation.object, seq);
        if (operation.op === 'create') this.deletedSeqs.delete(operation.object.id);
      }
    }
    for (const listener of this.listeners) listener(entries);
  }
}

function changeOf(
  state: BoardState,
  { operations, shownAt, transaction = randomUUID(), withheld }: ServerDecision<unknown>,
): Pick<Written, 'state' | 'changes'> {
  if (operations.length === 0) {
    return {
      state,
      changes: { seq: state.seq, saved: [], restored: [], deleted: [], removedTexts: new Map() },
    };
  }
  const changed = applyServerChange(state, operations, {
    transaction,
    ...(shownAt !== undefined && { shownAt: shownAt.toISOString() }),
  });
  const { entry } = changed;
  return {
    state: changed.state,
    changes: {
      seq: entry.seq,
      saved: [{ entry, result: acceptedResult(entry, []) }],
      // An object that was deleted before may come back with the same id.
      restored: operations.flatMap((each) => (each.op === 'put' ? [each.object.id] : [])),
      deleted: changed.deleted
        .filter(({ id }) => withheld?.has(id) !== true)
        .map((object) => ({ object, seq: entry.seq })),
      removedTexts: new Map(),
    },
  };
}

/** The database has answered that it does not take these values. Sending them again changes nothing. */
function isRefusedContent(error: unknown): boolean {
  return error instanceof DatabaseError && /^(22|23|54)/.test(error.code ?? '');
}

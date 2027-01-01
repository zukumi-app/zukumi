import { setTimeout as wait } from 'node:timers/promises';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import {
  limits,
  previewObjects,
  type BoardDocument,
  type BoardState,
  type Entry,
  type Id,
  type Stand,
  type Seq,
} from '@zukumi/model';
import type { BoardPreview } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { describeError } from '../log.ts';
import { Metrics } from '../metrics/metrics.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { BoardCopy, type Decide } from './board-copy.ts';
import { loadBoard } from './document-store.ts';
import type { EntryObserver } from './entry-observer.ts';
import type { TransactionGuard } from './guards.ts';
import { needsOf } from '../needs.ts';

const cleanupIntervalMs = 10_000;
const unusedCopyLifetimeMs = 5 * 60_000;

/** Numbers of a board that tell whether anything has changed. */
export interface BoardNumbers {
  readonly seq: Seq;
  readonly accessVersion: number;
  readonly version: number;
  readonly workshopVersion: number;
  readonly talkVersion: number;
  /** Of the settings of the organization. */
  readonly settingsVersion: number;
}

interface DocumentsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly bus: Bus;
  readonly metrics: Metrics;
}
export const documentsNeeds = needsOf<DocumentsNeeds>('Documents', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  bus: Bus,
  metrics: Metrics,
});

/** Contents of the boards: reading, writing and catching up. */
@Injectable()
export class Documents implements OnApplicationBootstrap {
  private readonly logger = new Logger(Documents.name);
  private readonly copies = new Map<Id, BoardCopy>();
  private readonly loading = new Map<Id, Promise<BoardCopy>>();
  private readonly usedAt = new Map<Id, number>();
  private readonly guards: TransactionGuard[] = [];
  private readonly observers: EntryObserver[] = [];
  private cleanup: NodeJS.Timeout | undefined;

  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly bus: Bus;
  private readonly metrics: Metrics;

  constructor(@documentsNeeds.injected { database, clock, access, bus, metrics }: DocumentsNeeds) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.bus = bus;
    this.metrics = metrics;
  }

  onApplicationBootstrap(): void {
    this.cleanup = setInterval(() => {
      this.tidyUp();
    }, cleanupIntervalMs);
  }

  /** Has to be called before the server listens. */
  guardWith(guard: TransactionGuard): void {
    this.guards.push(guard);
  }

  /** Has to be called before the server listens. */
  observeWith(observer: EntryObserver): void {
    this.observers.push(observer);
  }

  /** Resolves when everything received is written. */
  async settled(): Promise<void> {
    await Promise.all([...this.copies.values()].map((copy) => copy.settled()));
  }

  /** Ends the work on all boards. Nothing may be submitted afterwards. */
  async finish(): Promise<void> {
    clearInterval(this.cleanup);
    await this.settled();
    await Promise.all([...this.copies.values()].map((copy) => this.saveSnapshot(copy)));
  }

  async standOf(board: Id): Promise<Stand> {
    const stand = await this.database
      .selectFrom('board')
      .select(['epoch', 'seq'])
      .where('id', '=', board)
      .executeTakeFirst();
    if (stand === undefined) throw new ProblemException('not_found');
    return stand;
  }

  async open(board: Id): Promise<BoardDocument> {
    const copy = await this.copyOf(board);
    return copy.read(({ state: { epoch, seq, objects } }) => ({
      epoch,
      seq,
      objects: [...objects.values()],
    }));
  }

  /** For answers that need only a part of the contents. */
  async read<T>(board: Id, use: (state: BoardState) => T): Promise<T> {
    const copy = await this.copyOf(board);
    return copy.read(({ state }) => use(state));
  }

  /**
   * Resolves once everybody may see everything saved until now. Whoever reads contents past this class
   * asks afterwards, because something could be shown while they are reading.
   */
  async untilShown(board: Id): Promise<void> {
    await this.read(board, () => undefined);
  }

  /** Does not keep the board in memory, because the overview shows many of them. */
  async preview(board: Id): Promise<BoardPreview> {
    const copy = this.copies.get(board);
    const previewOf = (state: BoardState): BoardPreview => ({
      objects: previewObjects(state, limits.previewObjects),
    });
    return copy === undefined
      ? previewOf(await this.readOnce(board))
      : copy.read(({ state }) => previewOf(state));
  }

  /**
   * Those of the ids that belong to an object right now. In contrast to all other readers it does not
   * wait until a change is shown, so it must only be asked about ids everybody knows already.
   */
  async existing(board: Id, ids: readonly Id[]): Promise<ReadonlySet<Id>> {
    const copy = await this.copyOf(board);
    return copy.existing(ids);
  }

  /** About how many objects there are. Changes of the last moment can be missing. */
  async sizeOf(board: Id): Promise<number> {
    return (await this.copyOf(board)).size;
  }

  /** A change by the server itself. */
  async change<T>(board: Id, decide: Decide<T>): Promise<T> {
    const copy = await this.copyOf(board);
    return copy.change(decide);
  }

  /** Afterwards the saved board contains nothing any more of what has just been hidden or deleted. */
  async renewSnapshot(board: Id): Promise<void> {
    const copy = await this.copyOf(board);
    // One that is running already may be older than the change. Then the second one is not.
    await this.saveSnapshot(copy);
    await this.saveSnapshot(copy);
  }

  /** Boards that no longer exist are missing in the answer. */
  async numbersOf(boards: readonly Id[]): Promise<ReadonlyMap<Id, BoardNumbers>> {
    if (boards.length === 0) return new Map();
    const rows = await this.database
      .selectFrom('board')
      .innerJoin('organization', 'organization.id', 'board.organization_id')
      .select([
        'board.id',
        'board.seq',
        'board.access_version as accessVersion',
        'board.version',
        'board.workshop_version as workshopVersion',
        'board.talk_version as talkVersion',
        'organization.version as settingsVersion',
      ])
      .where('board.id', 'in', boards)
      .execute();
    return new Map(rows.map(({ id, ...numbers }) => [id, numbers]));
  }

  /** Keeps the board in memory and reports its entries until the caller leaves. */
  async follow(
    board: Id,
    listener: (entries: readonly Entry[]) => void,
  ): Promise<{ readonly copy: BoardCopy; readonly leave: () => void }> {
    const copy = await this.copyOf(board);
    const stop = copy.listen(listener);
    return {
      copy,
      leave: () => {
        stop();
        this.usedAt.set(board, this.clock.now().getTime());
        if (!copy.isInUse) void this.saveSnapshot(copy);
      },
    };
  }

  private async readOnce(board: Id): Promise<BoardState> {
    const loaded = await loadBoard(this.database, board);
    if (loaded === null) throw new ProblemException('not_found');
    await wait(loaded.held.restAt(this.clock.now()));
    return loaded.state;
  }

  private async copyOf(board: Id): Promise<BoardCopy> {
    this.usedAt.set(board, this.clock.now().getTime());
    const known = this.copies.get(board) ?? this.loading.get(board);
    if (known !== undefined) return known;
    const loading = this.load(board);
    this.loading.set(board, loading);
    try {
      const copy = await loading;
      this.copies.set(board, copy);
      return copy;
    } finally {
      this.loading.delete(board);
    }
  }

  private async load(board: Id): Promise<BoardCopy> {
    const loaded = await loadBoard(this.database, board);
    if (loaded === null) throw new ProblemException('not_found');
    const { database, access, clock, metrics, guards, observers, bus } = this;
    return new BoardCopy(board, loaded, {
      database,
      access,
      clock,
      metrics,
      guards,
      observers,
      announce: (seq) => {
        bus.tellBoard(board, { type: 'entries', seq, savedAt: Date.now() });
      },
    });
  }

  private tidyUp(): void {
    const oldest = this.clock.now().getTime() - unusedCopyLifetimeMs;
    for (const [board, copy] of this.copies) {
      if (copy.needsSnapshot) void this.saveSnapshot(copy);
      if (copy.isInUse || (this.usedAt.get(board) ?? 0) >= oldest) continue;
      this.copies.delete(board);
      this.usedAt.delete(board);
    }
  }

  /** A missing snapshot costs time when loading, never data. */
  private async saveSnapshot(copy: BoardCopy): Promise<void> {
    try {
      await copy.saveSnapshot();
    } catch (error) {
      this.logger.warn('snapshot failed', describeError(error));
    }
  }
}

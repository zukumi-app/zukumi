import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { limits, type BoardState, type Entry, type Id } from '@zukumi/model';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import type { AfterSaving, EntryObserver } from '../document/entry-observer.ts';
import { describeError } from '../log.ts';
import { currentRound } from '../rounds/round-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { claimAutomaticVersion, insertClaimedVersion } from './version-store.ts';

/** How soon to look again when a round is on or another instance has been faster. */
const retryMs = 60_000;

/**
 * Keeps what a board was before somebody goes on working on it. The first change after a pause saves
 * the end of the last session, so that nothing gets lost with it.
 */
@Injectable()
export class AutomaticVersions implements EntryObserver, OnModuleInit {
  /** Until then there is nothing to do, so that a usual change does not ask the database. */
  private readonly restingUntil = new Map<Id, number>();

  private readonly logger = new Logger(AutomaticVersions.name);

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(Documents) private readonly documents: Documents,
  ) {}

  onModuleInit(): void {
    this.documents.observeWith(this);
  }

  async saved(
    board: Id,
    _entries: readonly Entry[],
    before: BoardState,
    transaction: Database,
  ): Promise<AfterSaving | null> {
    const now = this.clock.now();
    if (now.getTime() < (this.restingUntil.get(board) ?? 0)) return null;
    const isQuiet = (await currentRound(transaction, board, now)) === null;
    const claim = isQuiet ? await claimAutomaticVersion(transaction, board, now) : null;
    return () => {
      const pause = claim === null ? retryMs : limits.automaticVersionMs;
      this.restingUntil.set(board, now.getTime() + pause);
      // A new board has nothing to keep yet.
      if (claim === null || before.objects.size === 0) return;
      void this.keep(board, before, { now, ...claim });
    };
  }

  /** A missing version costs a way back, never a change. */
  private async keep(
    board: Id,
    before: BoardState,
    claim: Parameters<typeof insertClaimedVersion>[3],
  ): Promise<void> {
    try {
      await insertClaimedVersion(this.database, board, before, claim);
    } catch (error) {
      this.logger.warn('version not saved', describeError(error));
    }
  }
}

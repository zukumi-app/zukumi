import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { limits, type BoardState, type Id } from '@zukumi/model';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import type { AfterSaving, EntryObserver, SavedEntries } from '../document/entry-observer.ts';
import { describeError } from '../log.ts';
import { currentRound } from '../rounds/round-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { Pauses } from './pauses.ts';
import { claimAutomaticVersion, insertClaimedVersion, restUntilVersion } from './version-store.ts';
import { Inject } from '../inject.ts';

/** How soon to look again when a round is on. */
const duringRoundMs = 60_000;

/**
 * Keeps what a board was before somebody goes on working on it. The first change after a pause saves
 * the end of the last session, so that nothing gets lost with it.
 */
@Injectable()
export class AutomaticVersions implements EntryObserver, OnModuleInit {
  /** Until then there is nothing to do, so that a usual change does not ask the database. */
  private readonly pauses = new Pauses();

  private readonly logger = new Logger(AutomaticVersions.name);

  private readonly database: Database;
  private readonly clock: Clock;
  private readonly documents: Documents;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(Documents) documents: Documents,
  ) {
    this.database = database;
    this.clock = clock;
    this.documents = documents;
  }

  onModuleInit(): void {
    this.documents.observeWith(this);
  }

  async saved({ board, before }: SavedEntries, transaction: Database): Promise<AfterSaving | null> {
    const now = this.clock.now();
    if (this.pauses.has(board, now)) return null;
    if ((await currentRound(transaction, board, now)) !== null) {
      return () => {
        this.pauses.start(board, now, duringRoundMs);
      };
    }
    const claim = await claimAutomaticVersion(transaction, board, now);
    if (claim === null) {
      // Another instance has been faster.
      const rest = await restUntilVersion(transaction, board, now);
      return () => {
        this.pauses.start(board, now, rest);
      };
    }
    return () => {
      this.pauses.start(board, now, limits.automaticVersionMs);
      // A new board has nothing to keep yet.
      if (before.objects.size === 0) return;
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

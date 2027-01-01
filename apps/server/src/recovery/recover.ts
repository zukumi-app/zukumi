import { sql } from 'kysely';
import type { Id } from '@zukumi/model';
import { placesIn, readManifest } from '../backup/backup-set.ts';
import type { Database } from '../database/database.ts';
import { readRecords } from './recovery-list.ts';
import {
  endOpenings,
  endSessions,
  forgetConfirmations,
  renewHistories,
  replayRecords,
  type Replayed,
} from './replay.ts';

/** Longer than any change takes that had begun when the database was read. */
const overlapMs = 5 * 60_000;

/** What an operator has to know before anybody gets access again. Ids and numbers only. */
export interface RecoveryReport extends Replayed {
  readonly backup: string;
  /** Everything newer than that is lost, apart from deletions. */
  readonly startedAt: string;
  readonly damagedRecords: number;
  readonly unreadableBoards: readonly Id[];
  readonly endedSessions: number;
  readonly openRounds: number;
  readonly openVotes: number;
}

/** Prepares a recovered database, which nobody uses yet, for being used again. */
export async function recover(
  database: Database,
  directory: string,
  set: string,
): Promise<RecoveryReport> {
  const { startedAt } = await readManifest(directory, set);
  const from = new Date(new Date(startedAt).getTime() - overlapMs);
  const { records, damaged } = await readRecords(placesIn(directory).changes, from);
  const replayed = await replayRecords(database, records);
  await endOpenings(database);
  const endedSessions = await endSessions(database);
  await forgetConfirmations(database);
  const unreadableBoards = await renewHistories(database);
  return {
    backup: set,
    startedAt,
    ...replayed,
    damagedRecords: damaged,
    unreadableBoards,
    endedSessions,
    openRounds: await countOpen(database, 'round', 'shown_at'),
    openVotes: await countOpen(database, 'vote', 'closed_at'),
  };
}

async function countOpen(database: Database, table: string, end: string): Promise<number> {
  const { rows } = await sql<{ count: number }>`
    select count(*) as count from ${sql.table(table)} where ${sql.ref(end)} is null
  `.execute(database);
  return rows[0]?.count ?? 0;
}

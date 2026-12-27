import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import { retentionRules, type RetentionRule } from './retention-rules.ts';

/** At night, when the fewest people wait for the database. */
const hourOfRun = 3;
const rowsAtOnce = 1000;
/** Any fixed number, known only to this program. */
const lockKey = 7_440_003;

export interface RetentionResult {
  /** Deleted rows by rule. */
  readonly counts: Readonly<Record<string, number>>;
  readonly failures: readonly { readonly rule: string; readonly error: unknown }[];
}

/** Whether a night has passed since the last run. A missed run is made up for at once. */
export function isRunDue(last: Date | null, now: Date): boolean {
  if (last === null) return true;
  const latest = new Date(now);
  latest.setUTCHours(hourOfRun, 0, 0, 0);
  if (latest > now) latest.setUTCDate(latest.getUTCDate() - 1);
  return last < latest;
}

/** Deletes what has exceeded its period. Returns `null` if it is not time or somebody else does it. */
export async function runRetentionIfDue(
  database: Database,
  now: Date,
): Promise<RetentionResult | null> {
  // The lock belongs to one connection, so everything has to use the same one.
  return database.connection().execute(async (connection) => {
    if (!isRunDue(await lastRun(connection), now)) return null;
    if (!(await tryLock(connection))) return null;
    try {
      // Somebody else may have finished just before.
      if (!isRunDue(await lastRun(connection), now)) return null;
      return await run(connection, now);
    } finally {
      await sql`select pg_advisory_unlock(${lockKey})`.execute(connection);
    }
  });
}

async function run(database: Database, now: Date): Promise<RetentionResult> {
  const counts: Record<string, number> = {};
  const failures: { rule: string; error: unknown }[] = [];
  for (const rule of retentionRules) {
    try {
      counts[rule.name] = await deleteAll(database, rule, now);
    } catch (error) {
      // The other periods apply all the same.
      failures.push({ rule: rule.name, error });
    }
  }
  await database
    .insertInto('retention_run')
    .values({ at: now, counts: JSON.stringify(counts) })
    .execute();
  return { counts, failures };
}

async function deleteAll(database: Database, rule: RetentionRule, now: Date): Promise<number> {
  let total = 0;
  let deleted: number;
  do {
    deleted = await rule.deleteSome(database, now, rowsAtOnce);
    total += deleted;
  } while (deleted >= rowsAtOnce);
  return total;
}

async function lastRun(database: Database): Promise<Date | null> {
  const row = await database
    .selectFrom('retention_run')
    .select('at')
    .orderBy('at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row?.at ?? null;
}

async function tryLock(database: Database): Promise<boolean> {
  const { rows } = await sql<{ locked: boolean }>`
    select pg_try_advisory_lock(${lockKey}) as locked
  `.execute(database);
  return rows[0]?.locked === true;
}

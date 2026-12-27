import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { vi } from 'vitest';
import type { Database } from '../../src/database/database.ts';

/**
 * Holds the lock of a board, starts the given actions one after the other and lets go when all of them
 * wait. They then get their turn in this order.
 */
export async function queueBehindLock<T>(
  database: Database,
  board: Id,
  actions: readonly (() => Promise<T>)[],
): Promise<T[]> {
  const started = await database.transaction().execute(async (lock) => {
    await lock.selectFrom('board').select('id').where('id', '=', board).forUpdate().execute();
    const running: Promise<T>[] = [];
    for (const action of actions) {
      running.push(action());
      await vi.waitUntil(async () => (await countWaiting(lock)) === running.length, 10_000);
    }
    // Wrapped, because the transaction would wait for the promises themselves.
    return { running };
  });
  return Promise.all(started.running);
}

/**
 * Lets two requests meet: the first runs until it waits for the lock, then the second until it waits as
 * well or is done. Then the lock goes, and both finish.
 */
export async function meetAtLock<T>(
  database: Database,
  lock: (transaction: Database) => Promise<unknown>,
  first: () => Promise<T>,
  second: () => Promise<T>,
): Promise<[T, T]> {
  const started = await database.transaction().execute(async (transaction) => {
    await lock(transaction);
    const early = first();
    await vi.waitUntil(async () => (await countWaiting(transaction)) === 1, 10_000);
    let isDone = false;
    const late = second().finally(() => {
      isDone = true;
    });
    await vi.waitUntil(async () => isDone || (await countWaiting(transaction)) === 2, 10_000);
    // Wrapped, because the transaction would wait for the promises themselves.
    return { running: [early, late] as const };
  });
  return Promise.all(started.running);
}

/** How many transactions wait for a lock right now. */
export async function countWaiting(database: Database): Promise<number> {
  // A transaction would go on seeing only the connections there were when it looked for the first time.
  await sql`select pg_stat_clear_snapshot()`.execute(database);
  const { rows } = await sql`
    select from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `.execute(database);
  return rows.length;
}

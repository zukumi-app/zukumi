import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Database } from '../src/database/database.ts';
import { incognitoMode } from '../src/rounds/round-store.ts';
import { startServer, type TestServer } from './support/server.ts';

const now = new Date('2026-06-01T12:00:00Z');
let server: TestServer;

beforeAll(async () => {
  server = await startServer();
});

afterAll(async () => {
  await server.close();
});

/** One round a minute, all of them over for a long time. */
async function addEarlierRounds(board: Id, count: number): Promise<void> {
  await sql`
    insert into round (id, board_id, rect, pointers_at, names, others, starts_at, shown_at)
    select gen_random_uuid(), ${board}, '{}', '{}', 'shown', 'count',
      ${now}::timestamptz - number * interval '1 minute' - interval '1 day',
      ${now}::timestamptz - number * interval '1 minute' - interval '23 hours'
    from generate_series(1, ${count}::int) as number
  `.execute(server.database);
  await sql`analyze round`.execute(server.database);
}

/** How many rounds the current transaction has read. */
async function roundsRead(transaction: Database): Promise<number> {
  const { rows } = await sql<{ count: number }>`
    select seq_tup_read + coalesce(idx_tup_fetch, 0) as count
    from pg_stat_xact_user_tables where relname = 'round'
  `.execute(transaction);
  return rows[0]?.count ?? 0;
}

it('WRK-04: with many earlier rounds should find out whether one goes on without reading them', async () => {
  const aylin = await server.signIn('aylin');
  const board = await aylin.createBoard();
  await addEarlierRounds(board, 2_000);

  const { mode, count } = await server.database.transaction().execute(async (transaction) => {
    const before = await roundsRead(transaction);
    const found = await incognitoMode(transaction, board, now);
    return { mode: found, count: (await roundsRead(transaction)) - before };
  });

  expect(mode).toBeNull();
  expect(count).toBeLessThan(10);
});

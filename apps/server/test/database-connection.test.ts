import { sql } from 'kysely';
import pg from 'pg';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { createDatabase } from './database.ts';

let database: Database;
let administrator: pg.Client;

beforeEach(async () => {
  const databaseUrl = await createDatabase();
  database = connect(databaseUrl);
  administrator = new pg.Client({ connectionString: databaseUrl });
  await administrator.connect();
});

afterEach(async () => {
  await Promise.all([database.destroy(), administrator.end()]);
});

const sleeping = (seconds: number) => sql`select pg_sleep(${seconds})`.execute(database);

it('with every connection ended should answer again from the first failure on', async () => {
  await Promise.all(Array.from({ length: 15 }, () => sleeping(0.2)));
  const failing = sleeping(30).then(
    () => 'answered',
    () => 'failed',
  );
  await vi.waitUntil(async () => {
    const { rowCount } = await administrator.query(
      "select from pg_stat_activity where state = 'active' and query like '%pg_sleep%' and pid <> pg_backend_pid()",
    );
    return rowCount !== 0;
  });
  await administrator.query(
    'select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()',
  );
  const first = await failing;

  const answers = await Promise.allSettled(Array.from({ length: 15 }, () => sleeping(0)));

  expect(first).toBe('failed');
  expect(answers.filter(({ status }) => status === 'rejected')).toEqual([]);
});

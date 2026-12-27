import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { isMigrated, migrate } from '../src/database/migrator.ts';
import { createDatabase } from './database.ts';

const createExample: Migration = {
  up: async (database) => {
    await sql`create table example (id uuid primary key)`.execute(database);
  },
};
const failing: Migration = {
  up: async (database) => {
    await sql`create table half_done (id uuid primary key)`.execute(database);
    throw new Error('stopped');
  },
};
let database: Database;

beforeEach(async () => {
  database = connect(await createDatabase());
});

afterEach(async () => {
  await database.destroy();
});

async function tableExists(name: string): Promise<boolean> {
  const { rows } = await sql<{ found: boolean }>`
    select to_regclass(${name}) is not null as found
  `.execute(database);
  return rows[0]?.found ?? false;
}

it('with an empty database should apply all migrations in order', async () => {
  const applied = await migrate(database, { '0002_b': createExample, '0001_a': { up: noop } });

  expect(applied).toEqual(['0001_a', '0002_b']);
  expect(await tableExists('example')).toBe(true);
});

it('with a second run should change nothing', async () => {
  await migrate(database, { '0001_a': createExample });

  const applied = await migrate(database, { '0001_a': createExample });

  expect(applied).toEqual([]);
});

it('with two runs at the same time should apply each migration once', async () => {
  const runs = [1, 2].map(() => migrate(database, { '0001_a': createExample }));

  const applied = await Promise.all(runs);

  expect(applied.flat()).toEqual(['0001_a']);
});

it('with a failing migration should report it and leave nothing behind', async () => {
  const run = migrate(database, { '0001_a': failing });

  await expect(run).rejects.toThrow('Migration failed');
  expect(await tableExists('half_done')).toBe(false);
});

it('with a lower number added later should still apply it', async () => {
  await migrate(database, { '0020_b': { up: noop } });

  const applied = await migrate(database, { '0007_a': createExample, '0020_b': { up: noop } });

  expect(applied).toEqual(['0007_a']);
  expect(await tableExists('example')).toBe(true);
});

it('with a missing migration should not count as migrated', async () => {
  await migrate(database, { '0001_a': createExample });

  const migrated = await isMigrated(database, { '0001_a': createExample, '0002_b': { up: noop } });

  expect(migrated).toBe(false);
});

it('with a newer database should count as migrated, so that a rollback works', async () => {
  await migrate(database, { '0001_a': createExample, '0002_b': { up: noop } });

  const migrated = await isMigrated(database, { '0001_a': createExample });

  expect(migrated).toBe(true);
});

async function noop(): Promise<void> {
  // Stands for a migration whose content does not matter here.
}

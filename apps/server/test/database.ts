import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, inject } from 'vitest';
import { applicationRole } from '../src/database/application-role.ts';
import { connect, type Database } from '../src/database/database.ts';

/** Address of the same database for the running server, which does not own it. */
export function asApplication(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  url.username = applicationRole;
  return url.href;
}

/** Those of this test file. */
const created: string[] = [];

// They live in memory, where all test files together would not fit. Registered before any hook of the
// test file, this one runs after all of them.
afterAll(async () => {
  if (created.length === 0) return;
  await administrate(async (administration) => {
    for (const name of created.splice(0)) {
      // Forced, because a process that a test has ended may not have closed its connections yet.
      await sql`drop database ${sql.id(name)} with (force)`.execute(administration);
    }
  });
});

/** Creates an empty database of its own, so that test files do not affect each other. */
export function createDatabase(): Promise<string> {
  return copyDatabase('template1');
}

/** The same with all migrations. Tests of the migrations themselves begin with an empty one. */
export function createMigratedDatabase(): Promise<string> {
  return copyDatabase(inject('migratedDatabase'));
}

async function copyDatabase(template: string): Promise<string> {
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await administrate(async (administration) => {
    await sql`create database ${sql.id(name)} template ${sql.id(template)}`.execute(administration);
  });
  created.push(name);
  return `${inject('databaseServer')}/${name}`;
}

async function administrate(work: (administration: Database) => Promise<void>): Promise<void> {
  const administration = connect(`${inject('databaseServer')}/test`);
  try {
    await work(administration);
  } finally {
    await administration.destroy();
  }
}

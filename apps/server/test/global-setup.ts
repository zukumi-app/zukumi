import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sql } from 'kysely';
import type { TestProject } from 'vitest/node';
import { connect } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseServer: string;
    /** Name of the database that others are copied from. Nobody may connect to it. */
    migratedDatabase: string;
    busUrl: string;
  }
}

const file = fileURLToPath(new URL('compose.yml', import.meta.url));

function compose(...parameters: string[]): string {
  return execFileSync('docker', ['compose', '--file', file, ...parameters], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
}

/** Runs all migrations once, because a copy of the result takes far less time than running them again. */
async function createMigrated(server: string): Promise<string> {
  const name = 'migrated';
  const administration = connect(`${server}/test`);
  try {
    await sql`create database ${sql.id(name)}`.execute(administration);
  } finally {
    await administration.destroy();
  }
  const database = connect(`${server}/${name}`);
  try {
    await migrate(database, migrations);
  } finally {
    await database.destroy();
  }
  return name;
}

export default async function setup(project: TestProject): Promise<() => void> {
  const stop = (): void => {
    compose('down', '--volumes');
  };
  compose('up', '--wait', '--quiet-pull');
  try {
    const server = `postgres://test@${compose('port', 'postgres', '5432')}`;
    project.provide('databaseServer', server);
    project.provide('migratedDatabase', await createMigrated(server));
    project.provide('busUrl', `redis://${compose('port', 'valkey', '6379')}`);
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

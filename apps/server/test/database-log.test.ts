import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sql, type RawBuilder } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { createDemoDatabase } from './support/server.ts';

const content = `Confidential draft ${randomUUID()}`;
const testStack = fileURLToPath(new URL('compose.yml', import.meta.url));
const localStack = fileURLToPath(new URL('../../../docker-compose.yml', import.meta.url));
let database: Database;

beforeAll(async () => {
  database = connect(await createDemoDatabase());
  await sql`
    create table example (
      id uuid,
      body jsonb check (body ->> 'text' not like '%refused%'),
      unique (body)
    )
  `.execute(database);
});

afterAll(async () => {
  await database.destroy();
});

function logSettings(path: string): string[] {
  return (readFileSync(path, 'utf8').match(/\blog_\w+=\S+/g) ?? []).toSorted();
}

function readLog(): string {
  return execFileSync('docker', ['compose', '--file', testStack, 'logs', 'postgres'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

it('with the local stack should log what the test stack logs', () => {
  const settings = logSettings(localStack);

  expect(settings).toHaveLength(5);
  expect(logSettings(testStack)).toEqual(settings);
});

it('with failing queries should write no content into the log of the database', async () => {
  const twice = JSON.stringify({ text: content });
  const statements: RawBuilder<unknown>[] = [
    sql`insert into example (body) values (${JSON.stringify({ text: `${content} refused` })}::jsonb)`,
    sql`insert into example (body) values (${`{"text":"${content}\\u0000"}`}::jsonb)`,
    sql`insert into example (body) values (${`{"text":"${content}" broken`}::jsonb)`,
    sql`insert into example (body) values (${twice}::jsonb), (${twice}::jsonb)`,
    sql`insert into example (id) values (${content}::text::uuid)`,
    sql`select ${sql.lit(content)} from missing`,
  ];

  const attempts = await Promise.allSettled(
    statements.map((statement) => statement.execute(database)),
  );

  const log = readLog();
  expect(attempts.map(({ status }) => status)).toEqual(statements.map(() => 'rejected'));
  expect(log).toContain('database system is ready to accept connections');
  expect(log).not.toContain(content);
});

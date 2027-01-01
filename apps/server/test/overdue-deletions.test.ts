import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const hourMs = 60 * 60_000;
let server: TestServer;

beforeEach(async () => {
  server = await startServer();
});

afterEach(async () => {
  await server.close();
});

async function overdueHours(): Promise<number> {
  const text = await (await fetch(new URL('/health/metrics', server.url))).text();
  const seconds = /^zukumi_oldest_deletion_seconds (?<seconds>\S+)$/m.exec(text)?.groups?.[
    'seconds'
  ];
  return Math.round((Number(seconds) * 1000) / hourMs);
}

async function addRun(hoursAgo: number): Promise<void> {
  await sql`
    insert into retention_run (at, counts) values (now() - make_interval(hours => ${hoursAgo}), '{}')
  `.execute(server.database);
}

it.each([
  [0, 0],
  [23, 0],
  [72, 48],
])('with the periods checked %d hours ago should be %d hours late', async (hoursAgo, late) => {
  await addRun(hoursAgo);

  expect(await overdueHours()).toBe(late);
});

it.each([
  ['due for 30 hours', -30, 30],
  ['due tomorrow', 24, 0],
])('with the deletion of an account %s should count from its time', async (_case, hours, late) => {
  await addRun(1);
  await sql`
    update account set blocked_at = now(), deletion_at = now() + make_interval(hours => ${hours})
    where id = ${accountOf('emil')}
  `.execute(server.database);

  expect(await overdueHours()).toBe(late);
});

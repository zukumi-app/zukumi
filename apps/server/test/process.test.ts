import { randomUUID } from 'node:crypto';
import { boardPageSchema } from '@zukumi/model/service';
import pg from 'pg';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { demoId } from '../src/identity/demo-persons.ts';
import { createDatabase, createMigratedDatabase } from './database.ts';
import { newNote, transaction } from './support/changes.ts';
import { LiveConnection } from './support/live.ts';
import { Processes } from './support/processes.ts';
import { createDemoDatabase, signIn } from './support/server.ts';

let processes: Processes;

beforeEach(async () => {
  processes = await Processes.create();
});

afterEach(async () => {
  await processes.cleanUp();
});

it('with a migrated database should become ready and end cleanly on SIGTERM', async () => {
  const server = await processes.startServer(await createMigratedDatabase());
  const ready = await fetch(`${server.url}/health/ready`);

  server.child.kill('SIGTERM');

  expect(await server.exited).toBe(0);
  expect(ready.status).toBe(200);
});

it('with a database that lacks a migration later on should no longer be ready', async () => {
  const databaseUrl = await createMigratedDatabase();
  const server = await processes.startServer(databaseUrl);
  const before = await fetch(`${server.url}/health/ready`);
  const owner = new pg.Client({ connectionString: databaseUrl });
  await owner.connect();

  await owner.query("delete from kysely_migration where name like '0001%'");

  const after = await fetch(`${server.url}/health/ready`);
  await owner.end();
  expect([before.status, after.status]).toEqual([200, 503]);
});

it('BRD-07 AK1: with the local environment should set up the demo content', async () => {
  const databaseUrl = await createDatabase();
  const setup = processes.run('migrate', { DATABASE_URL: databaseUrl, ZUKUMI_ENV: 'local' });
  await setup.exited;

  const server = await processes.startServer(databaseUrl);

  const client = await signIn(server.url, 'emil');
  const { items } = await client.get('/api/boards', boardPageSchema);
  // One board each for notes, planning, a process and a workshop, in every language.
  expect(items.map(({ name }) => name).toSorted()).toEqual(
    [
      'Winter party in the yard',
      'Tasks for the winter party',
      'How a tool is lent out',
      'Looking back at the summer party',
      'Winterfest im Hof',
      'Aufgaben für das Winterfest',
      'So wird ein Werkzeug verliehen',
      'Rückblick auf das Sommerfest',
    ].toSorted(),
  );
});

it('with no environment given should set up no demo content', async () => {
  const databaseUrl = await createDatabase();

  const setup = processes.run('migrate', { DATABASE_URL: databaseUrl });

  expect(await setup.exited).toBe(0);
  expect(setup.lines.join('')).toContain('migration completed');
  expect(setup.lines.join('')).not.toContain('demo');
});

it('ZUG-02 AK2: with demo people in the database should not set up the environment production', async () => {
  const databaseUrl = await createDemoDatabase();

  const setup = processes.run('migrate', { DATABASE_URL: databaseUrl });

  expect(await setup.exited).toBe(1);
  expect(setup.lines.join('')).toContain('demo people');
});

it('with a port that is taken should end the start and say why', async () => {
  const databaseUrl = await createDemoDatabase();
  const { url } = await processes.startServer(databaseUrl);

  const second = processes.startServer(databaseUrl, { PORT: new URL(url).port });

  await expect(second).rejects.toThrow('EADDRINUSE');
});

it.each([
  ['the environment production', { ZUKUMI_ENV: 'production' }, 'ZUKUMI_ENV'],
  ['a public address', { PUBLIC_ORIGIN: 'https://board.example.org' }, 'PUBLIC_ORIGIN'],
])('ZUG-02 AK2: with %s should end the start and say why', async (...[, changes, key]) => {
  const { exited, lines } = processes.run('main', {
    ZUKUMI_ENV: 'local',
    DATABASE_URL: 'postgres://127.0.0.1:1/a',
    VALKEY_URL: 'redis://127.0.0.1:1',
    PUBLIC_ORIGIN: 'http://127.0.0.1:7440',
    MEDIA_DIRECTORY: '/media',
    SETTINGS_KEY_FILE: '/settings-key',
    ...changes,
  });

  expect(await exited).toBe(1);
  expect(lines.join('')).toContain('The demo sign-in only starts in a local or test environment');
  expect(lines.join('')).toContain(key);
});

it.each(['main', 'migrate'] as const)(
  'with an invalid configuration should end %s and log the key without the value',
  async (command) => {
    const { exited, lines } = processes.run(command, {
      DATABASE_URL: 'mysql://secret@example.org',
    });

    expect(await exited).toBe(1);
    expect(lines.join('')).toContain('DATABASE_URL');
    expect(lines.join('')).not.toContain('secret');
  },
);

it('with an unreachable database should fail the migration', async () => {
  const { exited, lines } = processes.run('migrate', {
    DATABASE_URL: 'postgres://a:secret@127.0.0.1:1/a',
  });

  expect(await exited).toBe(1);
  expect(lines.join('')).toContain('ECONNREFUSED');
  expect(lines.join('')).not.toContain('secret');
});

it('with a time offset in a test should count the deadline of sessions from there', async () => {
  const databaseUrl = await createDemoDatabase();
  const [now, later] = await Promise.all([
    processes.startServer(databaseUrl),
    processes.startServer(databaseUrl, { TEST_TIME_OFFSET_MS: String(12 * 60 * 60 * 1000) }),
  ]);
  const client = await signIn(now.url, 'mira');
  client.url = later.url;

  const { status } = await client.request('GET', '/api/me');

  expect(status).toBe(401);
});

it('with a due task still running should no longer be ready as soon as it is told to end', async () => {
  const databaseUrl = await createDemoDatabase();
  const server = await processes.startServer(databaseUrl);
  const blocker = new pg.Client({ connectionString: databaseUrl });
  await blocker.connect();
  await blocker.query('begin; lock table vote in access exclusive mode');
  await waitForLock(blocker);

  server.child.kill('SIGTERM');

  await vi.waitUntil(async () => (await fetch(`${server.url}/health/ready`)).status === 503, {
    timeout: 1_000,
    interval: 10,
  });
  await blocker.end();
  expect(await server.exited).toBe(0);
});

/** Asks for the locks themselves, because a transaction sees the activity only as it was at first. */
async function waitForLock(observer: pg.Client): Promise<void> {
  await vi.waitUntil(async () => {
    const { rowCount } = await observer.query(
      'select from pg_locks where not granted and database = (select oid from pg_database where datname = current_database())',
    );
    return rowCount !== 0;
  });
}

it('with a database that no longer answers should end after 25 seconds all the same', async () => {
  const databaseUrl = await createDemoDatabase();
  const server = await processes.startServer(databaseUrl);
  const client = await signIn(server.url, 'mira');
  const connection = await LiveConnection.join(client, demoId('board/en'));
  const blocker = new pg.Client({ connectionString: databaseUrl });
  await blocker.connect();
  await blocker.query('begin; lock table board in access exclusive mode');
  connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });
  const toldAt = performance.now();
  server.child.kill('SIGTERM');

  const code = await server.exited;

  const duration = performance.now() - toldAt;
  await blocker.end();
  expect(code).toBe(1);
  expect(duration).toBeLessThan(27_000);
}, 40_000);

/** Ends all connections of the database while a change waits for a lock. */
async function restartWhileWriting() {
  const databaseUrl = await createDemoDatabase();
  const server = await processes.startServer(databaseUrl);
  const client = await signIn(server.url, 'mira');
  const connection = await LiveConnection.join(client, demoId('board/en'));
  const blocker = new pg.Client({ connectionString: databaseUrl });
  await blocker.connect();
  await blocker.query('begin; lock table board in access exclusive mode');
  const change = transaction(newNote(randomUUID()));
  connection.send({ type: 'transactions', transactions: [change] });
  await waitForLock(blocker);
  await blocker.query(
    'select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()',
  );
  await blocker.end();
  return { server, client, change, code: await connection.closed };
}

it('with the database restarted while somebody writes should go on afterwards', async () => {
  const { server, client, code } = await restartWhileWriting();

  expect(code).toBe(1006);
  expect((await client.request('GET', '/api/me')).status).toBe(200);
  expect(server.lines.join('')).toContain('connection lost');
});

it('with the database restarted while somebody writes should save the change when it is sent again', async () => {
  const { client, change } = await restartWhileWriting();
  const connection = await LiveConnection.join(client, demoId('board/en'));

  connection.send({ type: 'transactions', transactions: [change] });

  const { results } = await connection.next('results');
  connection.socket.terminate();
  expect(results).toMatchObject([{ transaction: change.id, status: 'accepted' }]);
});

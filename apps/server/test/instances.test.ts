import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { boardPageSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, inject, it, vi } from 'vitest';
import { connect } from '../src/database/database.ts';
import { BreakableLink } from './support/breakable-link.ts';
import { Browser } from './support/browser.ts';
import { newNote, newText, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { Processes, type ServerProcess } from './support/processes.ts';
import { accountOf, createDemoDatabase, signIn } from './support/server.ts';

const patience = { timeout: 15_000, interval: 10 };
let databaseUrl: string;
let bus: BreakableLink;
let processes: Processes;
let first: ServerProcess;
let second: ServerProcess;
let aylin: Client;
let jonas: Client;
let board: Id;

// Two real processes with one database, as in the local stack.
beforeEach(async () => {
  databaseUrl = await createDemoDatabase();
  bus = await BreakableLink.to(inject('busUrl'));
  processes = await Processes.create();
  [first, second] = await Promise.all([
    processes.startServer(databaseUrl, { VALKEY_URL: bus.url }),
    processes.startServer(databaseUrl, { VALKEY_URL: bus.url }),
  ]);
  aylin = await signIn(first.url, 'aylin');
  jonas = await signIn(second.url, 'jonas');
  board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
});

afterEach(async () => {
  await processes.cleanUp();
  await bus.cut();
});

async function savedTransactions(): Promise<Id[]> {
  const database = connect(databaseUrl);
  try {
    const rows = await database
      .selectFrom('board_entry')
      .select('transaction_id')
      .where('board_id', '=', board)
      .orderBy('seq')
      .execute();
    return rows.map((row) => row.transaction_id);
  } finally {
    await database.destroy();
  }
}

/** Read through the instance that is still running, stored in the real Valkey. */
async function presentPeople(): Promise<(string | null)[]> {
  const { items } = await jonas.get('/api/boards', boardPageSchema);
  const present = items.find(({ id }) => id === board)?.present ?? [];
  return present.map(({ name }) => name).toSorted((a, b) => ((a ?? '') < (b ?? '') ? -1 : 1));
}

/** Lets a browser add notes one after the other until told to stop, slowly enough for the limits. */
function keepWriting(browser: Browser): { stop: () => Id[] } {
  const written: Id[] = [];
  const timer = setInterval(() => {
    const change = transaction(newNote(randomUUID()));
    written.push(change.id);
    browser.submit(change);
  }, 20);
  return {
    stop: () => {
      clearInterval(timer);
      return written;
    },
  };
}

it('ZUS-05 AK3: with an instance killed while writing should lose and repeat nothing', async () => {
  const [a, b] = await Promise.all([Browser.open(aylin, board), Browser.open(jonas, board)]);
  const writers = [a, b].map(keepWriting);
  await vi.waitUntil(() => a.results.size > 20, patience);
  const confirmed = [...a.results.keys()];
  first.child.kill('SIGKILL');
  await a.connection.closed;
  const lostAt = performance.now();
  a.lose();

  await a.connect(second.url);

  const reconnectedAfter = performance.now() - lostAt;
  const written = writers.flatMap((writer) => writer.stop());
  await vi.waitUntil(() => a.waiting === 0 && b.waiting === 0, patience);
  await vi.waitUntil(
    () => a.objects.length === written.length && b.objects.length === written.length,
    patience,
  );
  const saved = await savedTransactions();
  expect(confirmed.every((id) => saved.includes(id))).toBe(true);
  expect(saved.toSorted()).toEqual(written.toSorted());
  expect([...a.results.values(), ...b.results.values()].map(({ status }) => status)).toEqual(
    written.map(() => 'accepted'),
  );
  expect(a.objects).toEqual(b.objects);
  expect(reconnectedAfter).toBeLessThan(5_000);
});

it('ZUS-04 AK3: with the answer lost after saving should repeat without a second entry', async () => {
  const [a, b] = await Promise.all([Browser.open(aylin, board), Browser.open(jonas, board)]);
  const note = randomUUID();
  const change = transaction(newNote(note), newText(note, 'Only once'));
  a.submit(change);
  await a.cutConnection();
  await b.connection.next('entries');

  await a.connect(second.url);

  await vi.waitUntil(() => a.waiting === 0, patience);
  expect(await savedTransactions()).toEqual([change.id]);
  expect(a.results.get(change.id)).toMatchObject({ status: 'accepted', seq: 1, overruled: [] });
});

it('Q-12: with the bus gone should still deliver changes and catch up when it returns', async () => {
  const [a, b] = await Promise.all([Browser.open(aylin, board), Browser.open(jonas, board)]);
  await bus.cut();
  const [during, after] = [transaction(newNote(randomUUID())), transaction(newNote(randomUUID()))];
  const sentAt = performance.now();
  a.submit(during);
  await b.connection.next('entries', ({ entries }) =>
    entries.some((entry) => entry.transaction === during.id),
  );
  const arrivedAfter = performance.now() - sentAt;
  await bus.restore();

  b.submit(after);
  await a.connection.next('entries', ({ entries }) =>
    entries.some((entry) => entry.transaction === after.id),
  );

  expect(arrivedAfter).toBeLessThan(1_000);
  expect(await savedTransactions()).toEqual([during.id, after.id]);
  expect(a.objects).toEqual(b.objects);
});

it.each([
  ['the bus', () => Promise.resolve(undefined)],
  ['no bus', () => bus.cut()],
])('ZUG-10 AK3: with %s should close the board within two seconds', async (_case, prepare) => {
  const browser = await Browser.open(jonas, board);
  await prepare();
  const withdrawnAt = performance.now();
  await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`);

  const { reason } = await browser.connection.next('bye');

  expect(reason).toBe('no_access');
  expect(performance.now() - withdrawnAt).toBeLessThan(2_000);
});

it('ZUG-03 AK3: with no bus should close boards on all instances after a sign-out', async () => {
  const elsewhere = await signIn(second.url, 'aylin');
  const browser = await Browser.open(elsewhere, board);
  await bus.cut();
  const signedOutAt = performance.now();
  await aylin.request('POST', '/auth/logout-all');

  const { reason } = await browser.connection.next('bye');

  expect(reason).toBe('signed_out');
  expect(performance.now() - signedOutAt).toBeLessThan(5_000);
});

it.each([
  ['the bus', () => Promise.resolve(undefined)],
  ['no bus', () => bus.cut()],
])(
  'VWC-03 AK1: with %s should end every session of a blocked account on both instances within five seconds',
  async (_case, prepare) => {
    const elsewhere = await signIn(second.url, 'aylin');
    const browsers = [await Browser.open(aylin, board), await Browser.open(elsewhere, board)];
    await prepare();
    const blockedAt = performance.now();
    // Jonas is an administrator of the organization.
    const { status } = await jonas.request(
      'PUT',
      `/api/organization/accounts/${accountOf('aylin')}/block`,
    );

    const byes = await Promise.all(browsers.map(({ connection }) => connection.next('bye')));

    const answers = [
      await aylin.request('GET', '/api/me'),
      await elsewhere.request('GET', '/api/me'),
    ];
    expect(status).toBe(204);
    expect(byes.map(({ reason }) => reason)).toEqual(['signed_out', 'signed_out']);
    expect(performance.now() - blockedAt).toBeLessThan(5_000);
    expect(answers.map((answer) => answer.status)).toEqual([401, 401]);
  },
);

it('with an instance told to end should save everything, say goodbye and end cleanly', async () => {
  const [a, b] = await Promise.all([Browser.open(aylin, board), Browser.open(jonas, board)]);
  const writer = keepWriting(a);
  await vi.waitUntil(() => a.results.size > 5, patience);
  first.child.kill('SIGTERM');

  const bye = await a.connection.next('bye');

  a.lose();
  const written = writer.stop();
  const code = await first.exited;
  await a.connect(second.url);
  await vi.waitUntil(() => a.waiting === 0 && b.objects.length === written.length, patience);
  expect(bye.reason).toBe('shutting_down');
  expect(bye.retryAfterMs).toBeGreaterThanOrEqual(0);
  expect(bye.retryAfterMs).toBeLessThanOrEqual(2_000);
  expect(code).toBe(0);
  expect((await savedTransactions()).toSorted()).toEqual(written.toSorted());
});

it('with somebody writing faster than the database saves should still say goodbye', async () => {
  const database = connect(databaseUrl);
  await sql`
    create function wait_a_moment() returns trigger language plpgsql as $$
      begin perform pg_sleep(0.06); return null; end $$;
    create trigger slow after insert on board_entry execute function wait_a_moment();
  `.execute(database);
  await database.destroy();
  const browser = await Browser.open(aylin, board);
  const writer = keepWriting(browser);
  await vi.waitUntil(() => browser.results.size > 5, patience);
  first.child.kill('SIGTERM');

  const { reason } = await browser.connection.next('bye');

  browser.lose();
  const written = writer.stop();
  await browser.connect(second.url);
  await vi.waitUntil(() => browser.waiting === 0, patience);
  expect(reason).toBe('shutting_down');
  expect((await savedTransactions()).toSorted()).toEqual(written.toSorted());
});

it('with an instance told to end should leave the load balancer time before saying goodbye', async () => {
  const { connection } = await Browser.open(aylin, board);
  first.child.kill('SIGTERM');
  await vi.waitUntil(
    async () => (await fetch(`${first.url}/health/ready`)).status === 503,
    patience,
  );
  const notReadyAt = performance.now();

  await connection.next('bye');

  expect(performance.now() - notReadyAt).toBeGreaterThan(2_000);
});

it('with an instance gone should no longer show its people after a while', async () => {
  const [a, b] = await Promise.all([Browser.open(aylin, board), Browser.open(jonas, board)]);
  const { connection } = await a.connection.next('welcome');
  await b.connection.until('Aylin', () =>
    [
      ...b.connection.of('welcome').flatMap(({ people }) => people),
      ...b.connection.of('presence').flatMap(({ joined }) => joined),
    ].find((person) => person.connection === connection),
  );
  first.child.kill('SIGKILL');

  const { left } = await b.connection.next(
    'presence',
    (message) => message.left.includes(connection),
    15_000,
  );

  expect(left).toEqual([connection]);
});

it('BRD-01 AK2: with an instance gone should list its people no longer, but all others', async () => {
  await Promise.all([Browser.open(aylin, board), Browser.open(jonas, board)]);
  await vi.waitUntil(async () => (await presentPeople()).length === 2, patience);
  first.child.kill('SIGKILL');
  const killedAt = performance.now();

  await vi.waitUntil(async () => (await presentPeople()).length < 2, {
    timeout: 15_000,
    interval: 250,
  });

  // Whoever is still there has to be reported again before the report expires.
  expect(performance.now() - killedAt).toBeGreaterThan(6_000);
  expect(await presentPeople()).toEqual(['Jonas Perlich']);
});

it('with logs of a whole session should contain neither people nor contents', async () => {
  const browser = await Browser.open(aylin, board);
  const note = randomUUID();
  browser.submit(transaction(newNote(note), newText(note, 'Confidential draft')));
  await vi.waitUntil(() => browser.waiting === 0, patience);

  const logs = first.lines.join('\n');

  const token = aylin.cookie.split('=')[1] ?? '';
  expect(logs).toContain('/api/boards/:board/document');
  expect(
    [
      ...['Aylin', 'Torun', 'Test board', 'Confidential', '127.0.0.1'],
      ...[token, board, accountOf('aylin')],
    ].filter((secret) => logs.includes(secret)),
  ).toEqual([]);
});

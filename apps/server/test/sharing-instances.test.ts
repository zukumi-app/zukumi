import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { boardSharingSchema, meSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, inject, it, vi } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { lockBoard } from '../src/document/document-store.ts';
import { BreakableLink } from './support/breakable-link.ts';
import { Browser } from './support/browser.ts';
import { newNote, newText, transaction } from './support/changes.ts';
import { Client } from './support/client.ts';
import { acceptLink, createLink, inTime, join, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { countWaiting } from './support/locks.ts';
import { Processes, type ServerProcess } from './support/processes.ts';
import { accountOf, createDemoDatabase, signIn } from './support/server.ts';

const longestDelayMs = 2_000;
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
});

afterEach(async () => {
  await processes.cleanUp();
  await bus.cut();
});

/** The same browser with a tab that has ended up on the other instance. */
function tabAt(url: string, client: Client): Client {
  const tab = new Client(url);
  tab.cookie = client.cookie;
  return tab;
}

const withAndWithoutBus = [
  ['the bus', () => Promise.resolve()],
  ['no bus', () => bus.cut()],
] as const;

it.each(withAndWithoutBus)(
  'ZUG-06 AK7: with %s should close both tabs of a removed guest within two seconds',
  async (...[, prepare]) => {
    const { token } = await createLink(aylin, board);
    const guest = await joinedGuest(first.url, token);
    const { person } = await guest.get('/api/me', meSchema);
    const tabs = [
      await LiveConnection.join(guest, board),
      await LiveConnection.join(tabAt(second.url, guest), board),
    ];
    await prepare();
    const removedAt = performance.now();
    await aylin.request('DELETE', `/api/boards/${board}/guests/${person.id}`);

    const goodbyes = await Promise.all(tabs.map((tab) => tab.next('bye')));

    expect(goodbyes.map(({ reason }) => reason)).toEqual(['no_access', 'no_access']);
    expect(performance.now() - removedAt).toBeLessThan(longestDelayMs);
  },
);

it.each(withAndWithoutBus)(
  'ZUG-04 AK3: with %s should close the board for everybody from a revoked link within two seconds',
  async (...[, prepare]) => {
    const { link, token } = await createLink(aylin, board);
    const guest = await joinedGuest(second.url, token);
    await acceptLink(jonas, token);
    const connections = [
      await LiveConnection.join(guest, board),
      await LiveConnection.join(jonas, board),
    ];
    await prepare();
    const revokedAt = performance.now();
    await aylin.request('DELETE', `/api/boards/${board}/links/${link.id}`);

    const goodbyes = await Promise.all(connections.map((connection) => connection.next('bye')));

    expect(goodbyes.map(({ reason }) => reason)).toEqual(['no_access', 'no_access']);
    expect(performance.now() - revokedAt).toBeLessThan(longestDelayMs);
  },
);

it('Q-31: with a link ending while a guest writes should close the board within two seconds', async () => {
  const { link, token } = await createLink(aylin, board, 'edit', inTime(3_000));
  const guest = await joinedGuest(second.url, token);
  const browser = await Browser.open(guest, board);
  const writing = writeSteadily(browser);

  const { reason } = await browser.connection.next('bye').finally(writing.stop);

  const expiresAt = new Date(link.expiresAt).getTime();
  const lateMs = Date.now() - expiresAt;
  expect(reason).toBe('no_access');
  expect(lateMs).toBeGreaterThanOrEqual(0);
  expect(lateMs).toBeLessThan(longestDelayMs);
  expect(browser.results.size).toBeGreaterThan(0);
  // The server cannot have looked at any of these before the end.
  const late = writing.submittedFrom(expiresAt);
  expect(late.length).toBeGreaterThan(0);
  expect(await savedAmong(late)).toEqual([]);
  // Nor may it keep any that it got before, but wrote long after it.
  expect(await entriesSavedAfter(expiresAt + 100)).toEqual([]);
});

it('Q-31: with a link ending while a change waits for its turn should not save it', async () => {
  const { link, token } = await createLink(aylin, board, 'edit', inTime(3_000));
  const guest = await joinedGuest(second.url, token);
  const connection = await LiveConnection.join(guest, board);
  const late = transaction(newNote(randomUUID()));

  await behindLock(async (lock) => {
    connection.send({ type: 'transactions', transactions: [late] });
    await vi.waitUntil(async () => (await countWaiting(lock)) > 0, longestDelayMs);
    expect(Date.now()).toBeLessThan(new Date(link.expiresAt).getTime());
    await vi.waitUntil(() => Date.now() > new Date(link.expiresAt).getTime(), 5_000);
  });

  expect(await savedAmong([late.id])).toEqual([]);
});

it.each([
  ['ahead of', true],
  ['behind', false],
])(
  'ZUG-04 AK3: with a change that gets its turn %s the revocation should save it: %s',
  async (...[, isFirst]) => {
    const { link, token } = await createLink(aylin, board, 'edit');
    const guest = await joinedGuest(second.url, token);
    const connection = await LiveConnection.join(guest, board);
    const change = transaction(newNote(randomUUID()));
    const write = () => {
      connection.send({ type: 'transactions', transactions: [change] });
    };
    const revoke = () => aylin.request('DELETE', `/api/boards/${board}/links/${link.id}`);
    let revoked: ReturnType<typeof revoke> | undefined;

    await behindLock(async (lock) => {
      if (isFirst) write();
      else revoked = revoke();
      await vi.waitUntil(async () => (await countWaiting(lock)) === 1, longestDelayMs);
      if (isFirst) revoked = revoke();
      else write();
      await vi.waitUntil(async () => (await countWaiting(lock)) === 2, longestDelayMs);
    });

    expect((await revoked)?.status).toBe(204);
    expect(await savedAmong([change.id])).toEqual(isFirst ? [change.id] : []);
  },
);

it('ZUG-04 AK3: with the link revoked while a guest writes should save nothing from that moment on', async () => {
  const { link, token } = await createLink(aylin, board, 'edit');
  const guest = await joinedGuest(second.url, token);
  const browser = await Browser.open(guest, board);
  const writing = writeSteadily(browser);
  await vi.waitUntil(() => browser.results.size > 0, { timeout: longestDelayMs });

  const { status } = await aylin.request('DELETE', `/api/boards/${board}/links/${link.id}`);

  const { reason } = await browser.connection.next('bye').finally(writing.stop);
  expect([status, reason]).toEqual([204, 'no_access']);
  expect(await entriesAfterRevoking(link.id)).toEqual([]);
});

/** Goes on writing until it is stopped, and remembers when it has sent what. */
function writeSteadily(browser: Browser) {
  const submitted: { readonly id: Id; readonly at: number }[] = [];
  const writer = setInterval(() => {
    const change = transaction(newNote(randomUUID()));
    submitted.push({ id: change.id, at: Date.now() });
    browser.submit(change);
  }, 20);
  return {
    stop: () => {
      clearInterval(writer);
    },
    submittedFrom: (time: number): Id[] =>
      submitted.filter(({ at }) => at >= time).map(({ id }) => id),
  };
}

async function inDatabase<T>(use: (database: Database) => Promise<T>): Promise<T> {
  const database = connect(databaseUrl);
  try {
    return await use(database);
  } finally {
    await database.destroy();
  }
}

/** While it runs, nobody else can change the board or the access to it. Then they take their turns. */
async function behindLock(prepare: (lock: Database) => Promise<void>): Promise<void> {
  await inDatabase((database) =>
    database.transaction().execute(async (lock) => {
      await lockBoard(lock, board);
      await prepare(lock);
    }),
  );
}

/** Those of the transactions that the board has kept, after everybody who was waiting had their turn. */
function savedAmong(transactions: readonly Id[]): Promise<Id[]> {
  return inDatabase(async (database) => {
    await vi.waitUntil(async () => (await countWaiting(database)) === 0, longestDelayMs);
    return database.transaction().execute(async (lock) => {
      await lockBoard(lock, board);
      const rows = await lock
        .selectFrom('board_entry')
        .select('transaction_id')
        .where('board_id', '=', board)
        .where('transaction_id', 'in', transactions)
        .execute();
      return rows.map((row) => row.transaction_id);
    });
  });
}

function entriesSavedAfter(time: number): Promise<unknown[]> {
  return inDatabase((database) =>
    database
      .selectFrom('board_entry')
      .select(['seq', 'created_at'])
      .where('board_id', '=', board)
      .where('created_at', '>', new Date(time))
      .execute(),
  );
}

/** Both times are taken under the lock of the board, so they are in the order in which it happened. */
function entriesAfterRevoking(link: Id): Promise<unknown[]> {
  return inDatabase((database) =>
    database
      .selectFrom('board_entry')
      .innerJoin('share_link', 'share_link.board_id', 'board_entry.board_id')
      .select(['board_entry.created_at', 'share_link.revoked_at'])
      .where('share_link.id', '=', link)
      .whereRef('board_entry.created_at', '>', 'share_link.revoked_at')
      .execute(),
  );
}

it('ZUG-10 AK4: with a link ending should fall back to the entry without closing the board', async () => {
  const { link, token } = await createLink(aylin, board, 'edit', inTime(3_000));
  await aylin.share(board, accountOf('jonas'), 'view');
  await acceptLink(jonas, token);
  const connection = await LiveConnection.join(jonas, board);

  const { right } = await connection.next('access');

  const lateMs = Date.now() - new Date(link.expiresAt).getTime();
  connection.socket.close();
  expect(right).toBe('view');
  expect(lateMs).toBeGreaterThanOrEqual(0);
  expect(lateMs).toBeLessThan(longestDelayMs);
});

it('ZUG-06 AK7: with a link replaced should not disturb the guests on either instance', async () => {
  const { link, token } = await createLink(aylin, board);
  const guest = await joinedGuest(second.url, token);
  const connection = await LiveConnection.join(guest, board);
  await aylin.request('POST', `/api/boards/${board}/links/${link.id}/replace`);

  connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });

  const { results } = await connection.next('results');
  connection.socket.close();
  expect(results).toMatchObject([{ status: 'accepted' }]);
  expect(connection.of('bye')).toEqual([]);
});

it('with guests joining on both instances at once should admit exactly 200 within an hour', async () => {
  const { link, token } = await createLink(aylin, board);
  const database = connect(databaseUrl);
  await sql`
    insert into guest (id, link_id, name, color, preferences, created_at, seen_at)
    select gen_random_uuid(), ${link.id}::uuid, 'Robin', 'ocean', '{}', now(), now()
    from generate_series(1, 190)
  `.execute(database);
  await database.destroy();

  const answers = await Promise.all(
    Array.from(Array(30).keys(), (index) =>
      join(new Client(index % 2 === 0 ? first.url : second.url), token),
    ),
  );

  const { links } = await aylin.get(`/api/boards/${board}/links`, boardSharingSchema);
  expect(answers.filter(({ status }) => status === 200)).toHaveLength(10);
  expect(answers.filter(({ status }) => status === 409)).toHaveLength(20);
  expect(links).toMatchObject([{ usedBy: 200 }]);
});

it('ZUG-05 AK1: with unknown addresses tried on both instances at once should answer about 20 only', async () => {
  const onSecond = tabAt(second.url, aylin);

  const answers = await Promise.all(
    Array.from(Array(40).keys(), (index) =>
      (index % 2 === 0 ? aylin : onSecond).request('POST', `/api/boards/${board}/invitations`, {
        body: { email: `nobody.${String(index)}@example.org`, right: 'view' },
      }),
    ),
  );

  expect(answers.filter(({ status }) => status === 400)).toHaveLength(20);
  expect(answers.filter(({ status }) => status === 429)).toHaveLength(20);
});

it('ZUG-04 AK4: with a guest working on the board should keep the secret and the name out of all logs', async () => {
  const { token } = await createLink(aylin, board);
  const guest = await joinedGuest(second.url, token, 'Robin Falkenried');
  const { person } = await guest.get('/api/me', meSchema);
  const browser = await Browser.open(guest, board);
  const note = randomUUID();
  browser.submit(transaction(newNote(note), newText(note, 'Confidential draft')));
  await vi.waitUntil(() => browser.waiting === 0);
  await aylin.request('DELETE', `/api/boards/${board}/guests/${person.id}`);

  const logs = [...first.lines, ...second.lines].join('\n');

  const cookie = guest.cookie.split('=')[1] ?? '';
  expect(logs).toContain('/api/guest');
  expect(logs).toContain('/api/boards/:board/guests/:guest');
  expect(
    ['Falkenried', 'Confidential', token, cookie, person.id, board].filter((secret) =>
      logs.includes(secret),
    ),
  ).toEqual([]);
});

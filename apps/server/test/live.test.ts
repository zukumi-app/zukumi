import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  can,
  limits,
  PROTOCOL_VERSION,
  type Id,
  type Presence,
  type PresentPerson,
  type Right,
  type Transaction,
} from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { Bus } from '../src/bus/bus.ts';
import { Documents } from '../src/document/documents.ts';
import { newNote, newText, transaction } from './support/changes.ts';
import { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { countWaiting } from './support/locks.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

const hidden: Presence = { pointer: null, selection: [], writing: null, moving: null };
let first: TestServer;
let second: TestServer;
let aylin: Client;
let jonas: Client;
let opened: LiveConnection[] = [];

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  [aylin, jonas] = await Promise.all([first.signIn('aylin'), second.signIn('jonas')]);
});

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

async function open(client: Client, board: string, origin?: string | null) {
  const connection = await LiveConnection.open(client, board, {
    ...(origin !== undefined && { origin }),
  });
  opened.push(connection);
  return connection;
}

async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

/** Waits until somebody sees a connection, from the welcome or later. */
function personOn(observer: LiveConnection, connection: Id): Promise<PresentPerson> {
  return observer.until('the other person', () =>
    [
      ...observer.of('welcome').flatMap(({ people }) => people),
      ...observer.of('presence').flatMap(({ joined }) => joined),
    ].find((person) => person.connection === connection),
  );
}

/** Waits until the pointer of a connection has reached a place. */
function pointerAt(observer: LiveConnection, connection: Id, x: number): Promise<Presence> {
  return observer.until(`the pointer at ${String(x)}`, () =>
    [
      ...observer.of('welcome').flatMap(({ people }) => people),
      ...observer.of('presence').flatMap(({ changed, joined }) => [...changed, ...joined]),
    ]
      .filter((person) => person.connection === connection)
      .map(({ presence }) => presence)
      .find(({ pointer }) => pointer?.x === x),
  );
}

/** Everything sent before has arrived on both sides. */
function roundTrip({ socket }: LiveConnection): Promise<void> {
  return new Promise((resolve) => {
    socket.once('pong', () => {
      resolve();
    });
    socket.ping();
  });
}

/** One slow moment of a busy machine must not decide the test. The measurement checks Q-10, Q-11. */
function median(values: readonly number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
}

async function sharedBoard(right: Right = 'edit'): Promise<Id> {
  const board = await aylin.createBoard();
  if (right !== 'none') await aylin.share(board, accountOf('jonas'), right);
  return board;
}

it('ZUS-01 AK1: with changes on one instance should show them on the other within 150 ms', async () => {
  const board = await sharedBoard();
  const [here, there] = await Promise.all([join(aylin, board), join(jonas, board)]);
  const delays: number[] = [];

  for (let round = 0; round < 40; round += 1) {
    const change = transaction(newNote(randomUUID()));
    const sentAt = performance.now();
    here.send({ type: 'transactions', transactions: [change] });
    await there.next('entries', ({ entries }) =>
      entries.some((entry) => entry.transaction === change.id),
    );
    delays.push(performance.now() - sentAt);
  }

  expect(median(delays)).toBeLessThan(150);
});

it('with an own change should receive the entry before the result', async () => {
  const board = await sharedBoard();
  const here = await join(aylin, board);
  const change = transaction(newNote(randomUUID()));
  here.send({ type: 'transactions', transactions: [change] });

  const { results } = await here.next('results');

  const types = here.messages.map(({ type }) => type);
  expect(types.filter((type) => type === 'entries' || type === 'results')).toEqual([
    'entries',
    'results',
  ]);
  expect(results).toMatchObject([{ transaction: change.id, status: 'accepted', seq: 1 }]);
});

it('ZUS-05 AK4: with the change not yet in the database should not confirm it', async () => {
  const board = await sharedBoard();
  const here = await join(aylin, board);
  const change = transaction(newNote(randomUUID()));
  const confirmedDuringLock = await first.database.transaction().execute(async (lock) => {
    await lock.selectFrom('board').select('id').where('id', '=', board).forUpdate().execute();
    here.send({ type: 'transactions', transactions: [change] });
    await vi.waitUntil(async () => (await countWaiting(lock)) === 1);
    return here.of('results').length + here.of('entries').length;
  });

  const { results } = await here.next('results');

  const saved = await first.database
    .selectFrom('board_entry')
    .select('transaction_id')
    .where('board_id', '=', board)
    .execute();
  expect(confirmedDuringLock).toBe(0);
  expect(results).toMatchObject([{ transaction: change.id, status: 'accepted' }]);
  expect(saved).toEqual([{ transaction_id: change.id }]);
});

it('ZUS-01 AK1: with many changes on both instances should deliver all of them in order', async () => {
  const board = await sharedBoard();
  const connections = await Promise.all([join(aylin, board), join(jonas, board)]);
  for (let round = 0; round < 30; round += 1) {
    for (const connection of connections) {
      connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });
    }
  }

  const received = await Promise.all(
    connections.map((connection) =>
      connection.until('60 entries', () => {
        const numbers = connection
          .of('entries')
          .flatMap(({ entries }) => entries.map(({ seq }) => seq));
        return numbers.length >= 60 ? numbers : undefined;
      }),
    ),
  );

  const inOrder = Array.from({ length: 60 }, (_, index) => index + 1);
  expect(received).toEqual([inOrder, inOrder]);
});

it('with the welcome should tell the right, the time of the server and who is there', async () => {
  const board = await sharedBoard('view');
  const here = await join(aylin, board);
  const there = await join(jonas, board);

  const welcome = await there.next('welcome');

  const aylinHere = await personOn(there, (await here.next('welcome')).connection);
  expect(aylinHere).toMatchObject({ account: accountOf('aylin'), name: 'Aylin Torun' });
  expect(welcome).toMatchObject({ protocol: PROTOCOL_VERSION, right: 'view' });
  expect(Math.abs(Date.parse(welcome.serverTime) - Date.now())).toBeLessThan(5_000);
});

it('with somebody arriving should learn at once who is on the other instance', async () => {
  const delays: number[] = [];

  for (let round = 0; round < 10; round += 1) {
    const board = await sharedBoard('view');
    const { connection } = await (await join(aylin, board)).next('welcome');
    const there = await join(jonas, board);
    const arrivedAt = performance.now();
    await personOn(there, connection);
    delays.push(performance.now() - arrivedAt);
  }

  // The regular report comes every three seconds and must not be what everybody waits for.
  expect(Math.max(...delays)).toBeLessThan(2_000);
});

it('with a return after changes should get only the difference', async () => {
  const board = await sharedBoard();
  const [kept, moved, gone] = [randomUUID(), randomUUID(), randomUUID()];
  const here = await join(aylin, board);
  here.send({
    type: 'transactions',
    transactions: [transaction(newNote(kept), newNote(moved), newNote(gone))],
  });
  await here.next('results');
  const { stand } = await (await join(jonas, board)).next('catch_up');
  here.send({
    type: 'transactions',
    transactions: [
      transaction({ op: 'set', object: moved, props: { x: 9 } }, { op: 'delete', object: gone }),
    ],
  });
  await here.next(
    'results',
    ({ results }) => results[0]?.status === 'accepted' && results[0].seq === 2,
  );
  const returning = await open(jonas, board);
  returning.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand });

  const difference = await returning.next('catch_up');

  expect(difference.stand).toEqual({ epoch: stand.epoch, seq: 2 });
  expect(difference.objects).toMatchObject([{ id: moved, props: { x: 9 } }]);
  expect(difference.deleted).toEqual([gone]);
});

it.each([
  ['another epoch', { epoch: randomUUID(), seq: 0 }],
  ['a number from the future', { seq: 99 }],
])('with %s should ask to load the board again', async (_case, change) => {
  const board = await sharedBoard();
  const { stand } = await (await join(aylin, board)).next('catch_up');
  const connection = await open(aylin, board);
  connection.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand: { ...stand, ...change } });

  await connection.next('reload');

  expect(connection.of('catch_up')).toEqual([]);
});

it('with a second hello after a reload should continue on the same connection', async () => {
  const board = await sharedBoard();
  const { stand } = await (await join(aylin, board)).next('catch_up');
  const connection = await open(aylin, board);
  connection.send({
    type: 'hello',
    protocol: PROTOCOL_VERSION,
    stand: { epoch: randomUUID(), seq: 0 },
  });
  await connection.next('reload');
  connection.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand });

  const answer = await connection.next('catch_up');

  expect(answer.stand).toEqual(stand);
});

it('B17: with text written and deleted while away should not tell about it', async () => {
  const board = await sharedBoard();
  const note = randomUUID();
  const here = await join(aylin, board);
  const { stand } = await here.next('catch_up');
  here.send({
    type: 'transactions',
    transactions: [
      transaction(newNote(note), newText(note, 'Confidential draft')),
      transaction({ op: 'delete', object: note }),
    ],
  });
  await here.next('results');
  const returning = await open(jonas, board);
  returning.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand });

  const difference = await returning.next('catch_up');

  expect(difference).toMatchObject({ objects: [], deleted: [note] });
});

it('ZUS-02 AK2: with pointer, selection and writing should show them on the other instance', async () => {
  const board = await sharedBoard();
  const note = randomUUID();
  const [here, there] = await Promise.all([join(aylin, board), join(jonas, board)]);
  const { connection } = await here.next('welcome');
  const shown: Presence = { ...hidden, pointer: { x: 4, y: 2 }, selection: [note], writing: note };
  here.send({ type: 'presence', presence: shown });

  const presence = await pointerAt(there, connection, 4);

  expect(presence).toEqual(shown);
});

it('ZUS-03 AK3: with the rounds of a board read slowly should not forget where somebody is', async () => {
  const board = await sharedBoard();
  const { body } = await aylin.request('GET', `/api/boards/${board}/document`);
  const { epoch, seq } = boardDocumentSchema.parse(body);
  // Loaded already, so that only the rounds are missing.
  const { copy, leave } = await first.app.get(Documents).follow(board, () => undefined);
  const { here, arrived } = await first.database.transaction().execute(async (lock) => {
    await sql`lock table round in access exclusive mode`.execute(lock);
    const connection = await open(aylin, board);
    connection.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand: { epoch, seq } });
    // Like the browser, which says it once and then rests.
    const shown = connection.next('catch_up').then(() => {
      connection.send({ type: 'presence', presence: { ...hidden, pointer: { x: 4, y: 2 } } });
    });
    await connection.next('welcome');
    // Whatever does not wait for the rounds has happened now, the catch-up and then the place.
    await copy.read(() => undefined);
    for (let trip = 0; trip < 2; trip += 1) await roundTrip(connection);
    // Wrapped, because the transaction would wait for the promise itself.
    return { here: connection, arrived: { shown } };
  });
  await arrived.shown;
  const { connection } = await here.next('welcome');

  const there = await join(jonas, board);

  expect(await pointerAt(there, connection, 4)).toMatchObject({ pointer: { x: 4, y: 2 } });
  leave();
});

it('ZUS-02 AK1: with a moving pointer should show it on the other instance within 150 ms', async () => {
  const board = await sharedBoard();
  const [here, there] = await Promise.all([join(aylin, board), join(jonas, board)]);
  const { connection } = await here.next('welcome');
  const delays: number[] = [];

  for (let x = 1; x <= 40; x += 1) {
    const sentAt = performance.now();
    here.send({ type: 'presence', presence: { ...hidden, pointer: { x, y: 0 } } });
    await pointerAt(there, connection, x);
    delays.push(performance.now() - sentAt);
  }

  expect(median(delays)).toBeLessThan(150);
});

it('with someone leaving should tell the others', async () => {
  const board = await sharedBoard();
  const [here, there] = await Promise.all([join(aylin, board), join(jonas, board)]);
  const { connection } = await here.next('welcome');
  await personOn(there, connection);
  here.socket.close();

  const { left } = await there.next('presence', (message) => message.left.length > 0);

  expect(left).toEqual([connection]);
});

it('BRD-01 AK2: with people on both instances should name them in the overview', async () => {
  const board = await sharedBoard();
  await Promise.all([join(aylin, board), join(aylin, board), join(jonas, board)]);

  const { body } = await aylin.request('GET', '/api/boards');

  const { items } = body as { items: { id: Id; present: { name: string }[] }[] };
  const present = items.find(({ id }) => id === board)?.present.map(({ name }) => name);
  expect(present?.toSorted()).toEqual(['Aylin Torun', 'Jonas Perlich']);
});

it('with a failure while reporting who is there should keep the connection', async () => {
  const board = await sharedBoard();
  vi.spyOn(first.app.get(Bus).store, 'call').mockImplementationOnce(() => {
    throw new TypeError('Not a function');
  });
  const connection = await join(aylin, board);
  connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });

  const { results } = await connection.next('results');

  expect(results).toMatchObject([{ status: 'accepted' }]);
});

it.each(['view', 'comment', 'edit', 'full'] as const)(
  'ZUG-11 AK1: with the right "%s" should show the pointer and save changes only if allowed',
  async (right) => {
    const board = await sharedBoard(right);
    const connection = await join(jonas, board);
    const { connection: own } = await connection.next('welcome');
    connection.send({ type: 'presence', presence: { ...hidden, pointer: { x: 1, y: 1 } } });
    connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });

    const { results } = await connection.next('results');
    const shown = await pointerAt(connection, own, 1);

    expect(results).toMatchObject([
      can(right, 'edit_objects')
        ? { status: 'accepted' }
        : { status: 'rejected', reason: 'forbidden' },
    ]);
    expect(shown.pointer).toEqual({ x: 1, y: 1 });
  },
);

it('ZUG-10 AK3: with the right withdrawn should close the board within two seconds', async () => {
  const board = await sharedBoard();
  const connection = await join(jonas, board);
  const withdrawnAt = performance.now();
  await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`);

  const bye = await connection.next('bye');

  expect(bye).toEqual({ type: 'bye', reason: 'no_access', retryAfterMs: null });
  expect(performance.now() - withdrawnAt).toBeLessThan(2_000);
});

it('ZUG-10 AK4: with the right lowered should say so and stay open', async () => {
  const board = await sharedBoard('edit');
  const connection = await join(jonas, board);
  await aylin.share(board, accountOf('jonas'), 'view');

  const { right } = await connection.next('access');

  expect(right).toBe('view');
  expect(connection.of('bye')).toEqual([]);
});

it('ZUG-03 AK3: with a sign-out everywhere should close open boards within five seconds', async () => {
  const board = await sharedBoard();
  const [here, there] = await Promise.all([first.signIn('jonas'), second.signIn('jonas')]);
  const connections = await Promise.all([join(here, board), join(there, board)]);
  const signedOutAt = performance.now();
  await here.request('POST', '/auth/logout-all');

  const byes = await Promise.all(connections.map((connection) => connection.next('bye')));

  jonas = await second.signIn('jonas');
  expect(byes.map(({ reason }) => reason)).toEqual(['signed_out', 'signed_out']);
  expect(performance.now() - signedOutAt).toBeLessThan(5_000);
});

it('ZUG-03 AK1: with the session expired should close the open board', async () => {
  const own = await startServer({ databaseUrl: first.databaseUrl });
  const client = await own.signIn('aylin');
  const connection = await join(client, await client.createBoard());
  own.advanceTime(12 * 60 * 60 * 1000);

  const { reason } = await connection.next('bye');

  await own.close();
  expect(reason).toBe('signed_out');
});

it('ZUS-06 AK1: with a tab open for a day should go on from where it was once the person has signed in again', async () => {
  const own = await startServer({ databaseUrl: first.databaseUrl });
  const client = await own.signIn('aylin');
  const board = await client.createBoard();
  const tab = await join(client, board);
  const { stand } = await tab.next('catch_up');
  own.advanceTime(24 * 60 * 60 * 1000);
  await tab.next('bye');
  const { copy, leave } = await own.app.get(Documents).follow(board, () => undefined);
  await copy.submit(accountOf('aylin'), [transaction(newNote(randomUUID()))]);
  leave();

  const again = await open(await own.signIn('aylin'), board);
  again.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand });

  const { objects } = await again.next('catch_up');
  again.socket.terminate();
  await again.closed;
  await own.close();
  expect(objects).toHaveLength(1);
});

it('with the board renamed should ask to load its details again', async () => {
  const board = await sharedBoard();
  const connection = await join(jonas, board);
  await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { name: 'New name' },
  });

  const { area } = await connection.next('changed');

  expect(area).toBe('board');
});

it.each([
  ['no session', '', undefined, 401],
  ['a foreign origin', 'own', 'https://example.org', 403],
  ['no origin', 'own', null, 403],
] as const)('B7: with %s should not open a connection', async (_case, session, origin, status) => {
  const board = await sharedBoard();
  const client = new Client(first.url);
  client.cookie = session === 'own' ? aylin.cookie : '';

  await expect(open(client, board, origin)).rejects.toThrow(`Refused with ${String(status)}`);
});

it('B7: with a foreign name pointing to this machine should not open a connection', async () => {
  const board = await sharedBoard();
  const host = 'board.example.org';

  const opening = LiveConnection.open(aylin, board, { host, origin: `http://${host}` });

  await expect(opening).rejects.toThrow('Refused with 403');
});

it.each([
  ['a board without access', () => sharedBoard('none')],
  ['a board that does not exist', () => Promise.resolve(randomUUID())],
  ['an id that cannot exist', () => Promise.resolve('x')],
])('ZUG-10 AK2: with %s should answer as if there was no board', async (_case, find) => {
  const board = await find();

  await expect(open(jonas, board)).rejects.toThrow('Refused with 404');
});

it.each([
  ['no JSON', '{'],
  ['no type', '{}'],
  ['changes before the hello', JSON.stringify({ type: 'transactions', transactions: [] })],
  ['presence before the hello', JSON.stringify({ type: 'presence', presence: hidden })],
  ['a broken hello', JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION })],
  ['bytes instead of text', Buffer.from([1, 2, 3])],
])('with %s should end the connection and say why', async (_case, message) => {
  const connection = await open(aylin, await sharedBoard());
  connection.sendRaw(message);

  const { reason } = await connection.next('bye');

  expect(reason).toBe('invalid_message');
});

it('with a kind of message it does not know should go on', async () => {
  const board = await sharedBoard();
  const connection = await join(aylin, board);
  connection.sendRaw(JSON.stringify({ type: 'from_a_later_version' }));
  connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });

  const { results } = await connection.next('results');

  expect(results).toMatchObject([{ status: 'accepted' }]);
});

it('with a protocol it does not speak should say so', async () => {
  const connection = await open(aylin, await sharedBoard());
  const stand = { epoch: randomUUID(), seq: 0 };
  connection.send({ type: 'hello', protocol: PROTOCOL_VERSION + 1, stand });

  const { reason } = await connection.next('bye');

  expect(reason).toBe('protocol_unsupported');
});

it('B8: with a flood of messages should end the connection and say when to return', async () => {
  const connection = await join(aylin, await sharedBoard());
  for (let count = 0; count < 400; count += 1) {
    connection.send({ type: 'presence', presence: hidden });
  }

  const bye = await connection.next('bye');

  expect(bye).toMatchObject({ reason: 'too_many_messages', retryAfterMs: 5_000 });
});

it('B8: with as many changes in a message as allowed should answer each of them', async () => {
  const connection = await join(aylin, await sharedBoard());
  const changes = Array.from({ length: limits.transactionsPerMessage }, () => transaction());
  connection.send({ type: 'transactions', transactions: changes });

  const { results } = await connection.next('results');

  expect(results.map((result) => result.transaction)).toEqual(changes.map(({ id }) => id));
});

it('B8: with one change too many in a message should end the connection', async () => {
  const board = await sharedBoard();
  const connection = await join(aylin, board);
  const changes = Array.from({ length: limits.transactionsPerMessage + 1 }, () => transaction());
  connection.send({ type: 'transactions', transactions: changes });

  const { reason } = await connection.next('bye');

  const { body } = await aylin.request('GET', `/api/boards/${board}/document`);
  expect(reason).toBe('invalid_message');
  expect(body).toMatchObject({ seq: 0 });
});

it('B8: with a message over the size limit should close the connection', async () => {
  const connection = await join(aylin, await sharedBoard());
  connection.sendRaw('a'.repeat(limits.messageBytes + 1));

  const code = await connection.closed;

  expect(code).toBe(1009);
});

/** As many changes as fit into the largest messages, each a note with a long text. */
function largeMessages(count: number): Transaction[][] {
  return Array.from({ length: count }, () =>
    Array.from({ length: 80 }, () => {
      const note = randomUUID();
      return transaction(newNote(note), newText(note, 'a'.repeat(9_000)));
    }),
  );
}

/** Sends more than the server reads at once and waits until each change has an answer. */
async function sendLargeQueue(right: Right) {
  const connection = await join(jonas, await sharedBoard(right));
  const messages = largeMessages(6);
  const sent = messages.flat().map(({ id }) => id);
  for (const transactions of messages) connection.send({ type: 'transactions', transactions });
  const results = await connection.until('all answers', () => {
    const answers = connection.of('results').flatMap((message) => message.results);
    return answers.length < sent.length ? undefined : answers;
  });
  return { connection, sent, results };
}

it('B8, ZUS-04 AK3: with a queue larger than the server reads at once should save every change in its order', async () => {
  const { connection, sent, results } = await sendLargeQueue('edit');

  expect(results.map(({ transaction: id }) => id)).toEqual(sent);
  expect(results.filter(({ status }) => status !== 'accepted')).toEqual([]);
  expect(connection.of('bye')).toEqual([]);
});

it('B8, ZUS-05 AK2: with such a queue but no right to edit any more should refuse every change and stay open', async () => {
  const { connection, sent, results } = await sendLargeQueue('view');
  const last = transaction();

  connection.send({ type: 'transactions', transactions: [last] });

  await connection.next('results', (message) => message.results[0]?.transaction === last.id);
  const refused = results.filter(
    (each) => each.status === 'rejected' && each.reason === 'forbidden',
  );
  // Each message is refused on its own, so their answers may overtake one another.
  expect(refused.map(({ transaction: id }) => id).toSorted()).toEqual(sent.toSorted());
  expect(connection.of('bye')).toEqual([]);
});

it('with somebody gone while the server does not read them should tell the others', async () => {
  const board = await sharedBoard('view');
  const observer = await join(aylin, board);
  const connection = await join(jonas, board);
  const [welcome] = connection.of('welcome');
  await personOn(observer, welcome?.connection ?? '');
  for (const transactions of largeMessages(6))
    connection.send({ type: 'transactions', transactions });

  connection.socket.close();

  const { left } = await observer.next('presence', (message) => message.left.length > 0);
  expect(left).toEqual([welcome?.connection]);
});

it('B8: with ten connections of one person should refuse the eleventh', async () => {
  const board = await sharedBoard();
  const client = await second.signIn('mira');
  await aylin.share(board, accountOf('mira'), 'view');
  await Promise.all(Array.from({ length: 10 }, () => open(client, board)));
  const oneMore = await open(client, board);

  const { reason } = await oneMore.next('bye');

  expect(reason).toBe('too_many_connections');
});

it('with a board that cannot be loaded at first should let the next one in the same room try again', async () => {
  const board = await sharedBoard();
  vi.spyOn(first.app.get(Documents), 'follow').mockRejectedValueOnce(new Error('Not available'));
  const [unlucky, next] = [await open(aylin, board), await open(aylin, board)];
  const { epoch } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
  unlucky.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand: { epoch, seq: 0 } });
  const code = await unlucky.closed;
  next.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand: { epoch, seq: 0 } });

  const { stand } = await next.next('catch_up');

  expect(code).toBe(1006);
  expect(stand).toEqual({ epoch, seq: 0 });
});

it('B8: with no right to edit should refuse changes without waiting for the lock', async () => {
  const board = await sharedBoard('view');
  const connection = await join(jonas, board);
  const refused = await first.database.transaction().execute(async (lock) => {
    await lock.selectFrom('board').select('id').where('id', '=', board).forUpdate().execute();
    connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });
    return connection.next('results');
  });

  expect(refused.results).toMatchObject([{ status: 'rejected', reason: 'forbidden' }]);
});

it('ZUS-05 AK1: with the right gone after saving should still confirm what was saved', async () => {
  const board = await sharedBoard('edit');
  const connection = await join(jonas, board);
  const change = transaction(newNote(randomUUID()));
  connection.send({ type: 'transactions', transactions: [change] });
  const before = await connection.next('results');
  await aylin.share(board, accountOf('jonas'), 'view');
  await connection.next('access');
  connection.send({
    type: 'transactions',
    transactions: [change, transaction(newNote(randomUUID()))],
  });

  const after = await connection.until('the second answer', () => connection.of('results')[1]);

  expect(after.results[0]).toEqual(before.results[0]);
  expect(after.results[1]).toMatchObject({ status: 'rejected', reason: 'forbidden' });
});

it('with an invalid name in one transaction should still save the changes of others', async () => {
  const board = await sharedBoard();
  const note = randomUUID();
  const [here, there] = await Promise.all([join(aylin, board), join(jonas, board)]);
  here.send({
    type: 'transactions',
    transactions: [transaction(newNote(note)), transaction({ op: 'delete', object: note })],
  });
  await here.next('results');
  here.send({
    type: 'transactions',
    transactions: [transaction({ op: 'set', object: note, props: { ['\u0000']: 1 } })],
  });
  there.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });

  const [own, others] = await Promise.all([
    here.until('the second answer', () => here.of('results')[1]),
    there.next('results'),
  ]);

  expect(own.results).toMatchObject([{ status: 'rejected', reason: 'invalid' }]);
  expect(others.results).toMatchObject([{ status: 'accepted' }]);
});

it('with the metrics should count without naming anybody', async () => {
  const board = await sharedBoard();
  const connection = await join(aylin, board);
  connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });
  await connection.next('results');

  const text = await (await fetch(`${first.url}/health/metrics`)).text();

  const people: Person[] = ['mira', 'jonas', 'aylin', 'lotte', 'emil'];
  expect(text).toMatch(/^zukumi_connections 1$/m);
  expect(text).toMatch(/^zukumi_bus_up 1$/m);
  expect(text).toMatch(/^zukumi_saving_seconds_count [1-9]/m);
  expect(text).not.toContain(board);
  expect(people.filter((person) => text.includes(accountOf(person)))).toEqual([]);
});

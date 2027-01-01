import { randomUUID } from 'node:crypto';
import { can, PROTOCOL_VERSION } from '@zukumi/model';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer } from './support/server.ts';
import {
  hidden,
  first,
  second,
  aylin,
  jonas,
  signInJonasAgain,
  open,
  join,
  pointerAt,
  sharedBoard,
  setUp,
  reset,
  tearDown,
} from './support/live-boards.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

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

  await signInJonasAgain();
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
  const { status } = await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { name: 'New name' },
  });

  const { area } = await connection.next('changed');

  expect(status).toBe(200);
  expect(area).toBe('board');
});

it('with the board changed right after the welcome and the hint lost should still tell', async () => {
  const board = await sharedBoard();
  const { stand } = await (await join(aylin, board)).next('catch_up');
  const connection = await open(jonas, board);
  const documents = second.app.get(Documents);
  const numbersOf = documents.numbersOf.bind(documents);
  const change = Promise.withResolvers<undefined>();
  // Whatever the server reads from here on already contains the change.
  const reading = vi.spyOn(documents, 'numbersOf').mockImplementation(async (boards) => {
    await change.promise;
    return numbersOf(boards);
  });
  connection.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand });
  await connection.next('welcome');
  await first.database
    .updateTable('board')
    .set({ name: 'New name', version: 2 })
    .where('id', '=', board)
    .execute();
  change.resolve(undefined);

  const { area } = await connection.next('changed');

  reading.mockRestore();
  expect(area).toBe('board');
});

it.each([
  ['no session', '', undefined, 401],
  ['a foreign origin', 'own', 'https://example.org', 403],
  ['no origin', 'own', null, 403],
] as const)('B7: with %s should not open a connection', async (...[, session, origin, status]) => {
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
])('ZUG-10 AK2: with %s should answer as if there was no board', async (...[, find]) => {
  const board = await find();

  await expect(open(jonas, board)).rejects.toThrow('Refused with 404');
});

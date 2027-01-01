import { randomUUID } from 'node:crypto';
import { PROTOCOL_VERSION } from '@zukumi/model';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { newNote, newText, transaction } from './support/changes.ts';
import { countWaiting } from './support/locks.ts';
import { accountOf } from './support/server.ts';
import {
  first,
  aylin,
  jonas,
  open,
  join,
  personOn,
  median,
  sharedBoard,
  sixtyEntries,
  setUp,
  reset,
  tearDown,
} from './support/live-boards.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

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

  const received = await Promise.all(connections.map((connection) => sixtyEntries(connection)));

  const inOrder = Array.from(Array(60).keys(), (index) => index + 1);
  expect(received).toEqual([inOrder, inOrder]);
});

it('with the welcome should tell the right, the time of the server and who is there', async () => {
  const board = await sharedBoard('view');
  const here = await join(aylin, board);
  const there = await join(jonas, board);

  const welcome = await there.next('welcome');

  const aylinHere = await personOn(there, (await here.next('welcome')).connection);
  expect(aylinHere).toMatchObject({ account: accountOf('aylin'), name: 'Aylin Torun' });
  expect(welcome).toMatchObject({ protocol: PROTOCOL_VERSION, right: 'view', knowsSeen: true });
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
])('with %s should ask to load the board again', async (...[, change]) => {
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

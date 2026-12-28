import { randomUUID } from 'node:crypto';
import { boardDocumentSchema, PROTOCOL_VERSION, type Presence } from '@zukumi/model';
import { boardPageSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { Bus } from '../src/bus/bus.ts';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import {
  hidden,
  first,
  aylin,
  jonas,
  open,
  join,
  personOn,
  pointerAt,
  roundTrip,
  median,
  sharedBoard,
  setUp,
  reset,
  tearDown,
} from './support/live-boards.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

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

  const { items } = await aylin.get('/api/boards', boardPageSchema);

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

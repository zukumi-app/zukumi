import { randomUUID } from 'node:crypto';
import { boardDocumentSchema, limits, PROTOCOL_VERSION } from '@zukumi/model';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import { accountOf, type Person } from './support/server.ts';
import {
  hidden,
  first,
  second,
  aylin,
  jonas,
  open,
  join,
  personOn,
  sharedBoard,
  largeMessages,
  sendLargeQueue,
  setUp,
  reset,
  tearDown,
} from './support/live-boards.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

it.each([
  ['no JSON', '{'],
  ['no type', '{}'],
  ['changes before the hello', JSON.stringify({ type: 'transactions', transactions: [] })],
  ['presence before the hello', JSON.stringify({ type: 'presence', presence: hidden })],
  ['a broken hello', JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION })],
  ['bytes instead of text', Buffer.from([1, 2, 3])],
])('with %s should end the connection and say why', async (...[, message]) => {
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

it.each([
  ['of the version before', PROTOCOL_VERSION - 1],
  ['of a later version', PROTOCOL_VERSION + 1],
])(
  'ZUS-06 AK2: with the protocol %s should say that it does not speak it',
  async (_case, protocol) => {
    const connection = await open(aylin, await sharedBoard());
    const stand = { epoch: randomUUID(), seq: 0 };
    connection.send({ type: 'hello', protocol, stand });

    const { reason } = await connection.next('bye');

    expect(reason).toBe('protocol_unsupported');
  },
);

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
    transactions: [transaction({ op: 'set', object: note, props: { '\u0000': 1 } })],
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
  expect(text).toMatch(/^zukumi_responses_total\{outcome="answered"\} [1-9]/m);
  expect(text).toMatch(/^zukumi_oldest_deletion_seconds \d/m);
  expect(text).not.toContain(board);
  expect(people.filter((person) => text.includes(accountOf(person)))).toEqual([]);
});

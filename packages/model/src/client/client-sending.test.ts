import { expect, it } from 'vitest';
import { kinds } from '../kinds/index.ts';
import { limits } from '../limits.ts';
import type { Operation, Transaction, SentTransaction } from '../operations.ts';
import {
  accepted,
  board,
  clientWith,
  first,
  note,
  ownText,
  queued,
  receiveResults,
  savedX,
  second,
  setX,
  text,
  third,
} from '../test-support/board-client.ts';
import { entry, idSource, noteObject, transaction } from '../test-support/factories.ts';
import { createBoardClient } from './index.ts';

it('with nothing to send should return no batch', () => {
  expect(clientWith().nextBatch()).toBeNull();
});

it('with a batch on its way should send further changes without waiting', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(1)), [], true);
  client.nextBatch();

  client.submit(transaction(second, setX(2)), [], true);

  expect(client.nextBatch()).toEqual([transaction(second, setX(2))]);
});

it('ZUS-04 AK4: with a batch on its way should hold back conditional changes', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(1)), [], true);
  client.nextBatch();

  client.submit(transaction(second, setX(2)), [], false);

  expect(client.nextBatch()).toBeNull();
});

it('ZUS-04 AK4: with undo stored before what it takes back should still send everything', () => {
  const step = { transactions: [second], compared: [], isRepeating: false };
  const undo = { ...queued(transaction(first, setX(0))), step };
  const later = [second, third].map((id, x) => queued(transaction(id, setX(x))));
  const client = createBoardClient({ now: () => 0 });

  client.load(board(), [undo, ...later]);

  expect(client.nextBatch()?.map(({ id }) => id)).toEqual([first, second, third]);
});

it('ZUS-04 AK4: with undo stored after what it takes back should wait for the answer', () => {
  const step = { transactions: [first], compared: [], isRepeating: false };
  const undo = { ...queued(transaction(second, setX(0))), step };
  const client = createBoardClient({ now: () => 0 });

  client.load(board(), [queued(transaction(first, setX(1))), undo]);

  expect(client.nextBatch()?.map(({ id }) => id)).toEqual([first]);
});

it('ZUS-04 AK4: with the own predecessor saved should raise the condition to its number', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(1)), [], true);
  client.nextBatch();
  client.submit(transaction(second, setX(2)), [], false);
  client.receive({ type: 'entries', entries: [entry(11, first, savedX(1))] });

  const outcome = receiveResults(client, accepted(first, 11));

  expect(outcome.requeued).toMatchObject([
    { transaction: { id: second }, own: { [`${note}/x`]: 11 } },
  ]);
  expect(client.nextBatch()).toMatchObject([{ operations: [{ ifUnchangedSince: { x: 11 } }] }]);
});

it('ZUS-04 AK4: with a lost connection should send everything again conditionally', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(1)), [], true);
  client.nextBatch();

  client.connectionLost();

  expect(client.nextBatch()).toMatchObject([
    { id: first, operations: [{ ifUnchangedSince: { x: 10 } }] },
  ]);
});

it('with a condition of its own should not replace it by the base', () => {
  const client = clientWith();

  client.submit(
    transaction(first, { op: 'set', object: note, props: { x: 1 }, ifUnchangedSince: { x: 4 } }),
    [],
    true,
  );

  expect(client.nextBatch()).toMatchObject([{ operations: [{ ifUnchangedSince: { x: 4 } }] }]);
});

it('with more changes than fit into one message should split them', () => {
  const client = clientWith();
  const operations = Array.from({ length: limits.operationsPerTransaction }, () => setX(1));
  for (const id of [first, second, third]) client.submit(transaction(id, ...operations), [], true);

  const batches = [client.nextBatch(), client.nextBatch()];

  expect(batches.map((batch) => batch?.map(({ id }) => id))).toEqual([[first, second], [third]]);
  expect(JSON.stringify(batches[0]).length).toBeLessThan(limits.messageBytes);
});

function messageLength(transactions: readonly SentTransaction[] | null): number {
  return JSON.stringify({ type: 'transactions', transactions }).length;
}

it('ZUS-04 AK3: with large waiting changes should fill messages up to the limit', () => {
  const nextId = idSource();
  const count = 400;
  const moves = Array.from({ length: 50 }, (_, x) => setX(x));
  const client = createBoardClient({ now: () => 0 });
  const waiting = Array.from({ length: count }, () => queued(transaction(nextId(), ...moves)));
  client.load(board(), waiting);

  const batch = client.nextBatch() ?? [];

  expect(batch.length).toBeLessThan(count);
  expect(messageLength(batch)).toBeLessThanOrEqual(limits.messageBytes);
  // One more transaction would not have fitted.
  expect(messageLength([...batch, ...batch.slice(-1)])).toBeGreaterThan(limits.messageBytes);
});

it.each([
  ['exactly full', 0, 3],
  ['one byte too long', 1, 2],
])('ZUS-04 AK3: with a message that would be %s should keep to the limit', (_case, extra, sent) => {
  const nextId = idSource();
  const typing = (length: number): Transaction =>
    transaction(nextId(), {
      op: 'text',
      object: note,
      field: 'text',
      generation: note,
      update: 'A'.repeat(length),
    });
  const rest = limits.messageBytes - messageLength([typing(0), typing(0), typing(0)]);
  const share = Math.floor(rest / 3);
  const waiting = [share, share, rest - 2 * share + extra].map((length) => queued(typing(length)));
  const client = createBoardClient({ now: () => 0 });
  client.load(board(), waiting);

  expect(client.nextBatch()).toHaveLength(sent);
});

it('ZUS-04 AK3: with a long queue should send it in allowed portions until nothing is left', () => {
  const nextId = idSource();
  const count = 2 * limits.transactionsPerMessage + 1;
  const client = createBoardClient({ now: () => 0 });
  const waiting = Array.from({ length: count }, (_, x) => queued(transaction(nextId(), setX(x))));
  client.load(board(), waiting);
  const portions: number[] = [];

  for (let batch = client.nextBatch(); batch !== null; batch = client.nextBatch()) {
    portions.push(batch.length);
    const { seq } = client.stand;
    const entries = batch.map(({ id }, index) => entry(seq + 1 + index, id));
    client.receive({ type: 'entries', entries });
    receiveResults(client, ...entries.map((each) => accepted(each.transaction, each.seq)));
  }

  const { transactionsPerMessage } = limits;
  expect(portions).toEqual([transactionsPerMessage, transactionsPerMessage, 1]);
  expect(client.pending).toEqual([]);
});

/** Larger than a message although the number of operations is allowed. */
function oversized(id: string): Transaction {
  const nextId = idSource();
  const shape = { x: 1, y: 1, order: 'V00000', ...kinds.shape.defaults() };
  const operations = Array.from({ length: limits.operationsPerTransaction }, (): Operation => ({
    op: 'create',
    object: nextId(),
    kind: 'shape',
    props: shape,
  }));
  return transaction(id, ...operations, text('AAA='));
}

it('ZUS-05 AK1: with a transaction larger than a message should refuse it and send the others', () => {
  const client = clientWith(board(), 77);
  client.submit(transaction(first, setX(1)), [], true);

  const { outcome } = client.submit(oversized(second), [ownText('kept')], true);
  client.submit(transaction(third, setX(3)), [], true);

  expect(outcome.rejected).toEqual([
    { transaction: second, status: 'rejected', reason: 'limit_reached' },
  ]);
  expect(outcome.settled.map((settled) => settled.transaction.id)).toEqual([second]);
  expect(outcome.keptTexts).toEqual([{ ...ownText('kept'), cause: 'limit_reached', at: 77 }]);
  expect(client.size).toBe(1);
  expect(client.nextBatch()?.map(({ id }) => id)).toEqual([first, third]);
});

it('ZUS-05 AK1: with a refused transaction should keep earlier text of the same field waiting', () => {
  const client = clientWith();
  client.submit(transaction(first, text('one')), [ownText('a')], true);

  client.submit(oversized(second), [ownText('ab')], true);

  expect(client.pending.map(({ transaction: { id }, texts }) => [id, texts])).toEqual([
    [first, [ownText('a')]],
  ]);
});

it('ZUS-05 AK1: with an oversized transaction in the storage should refuse it while loading', () => {
  const client = createBoardClient({ now: () => 0 });

  const outcome = client.load(board(), [
    queued(oversized(first)),
    queued(transaction(second, setX(2))),
  ]);

  expect(outcome.rejected).toMatchObject([{ transaction: first, reason: 'limit_reached' }]);
  expect(client.nextBatch()?.map(({ id }) => id)).toEqual([second]);
});

it('ZUS-04 AK3: with conditions that make a transaction longer should still fit into a message', () => {
  const nextId = idSource();
  const place = -1234.567890123456;
  const operations = Array.from({ length: limits.operationsPerTransaction }, () => ({
    op: 'set' as const,
    object: nextId(),
    props: { x: place, y: place, width: place, height: place },
  }));
  const seq = 1_234_567_890;
  const client = clientWith(board([noteObject(note)], seq));
  const { outcome } = client.submit(transaction(first, ...operations), [], true);

  client.connectionLost();

  expect(messageLength(transactionsOf(first, operations))).toBeLessThan(limits.messageBytes);
  expect(outcome.rejected).toMatchObject([{ reason: 'limit_reached' }]);
  expect(client.nextBatch()).toBeNull();
});

function transactionsOf(id: string, operations: Operation[]): Transaction[] {
  return [{ id, operations }];
}

it('ZUS-04 AK3: with waiting changes in Chinese should count bytes and send all of them', () => {
  const nextId = idSource();
  const altText = '梯'.repeat(500);
  const operations = Array.from({ length: 100 }, () => ({
    ...{ op: 'set' as const, object: note, props: { altText } },
  }));
  const client = createBoardClient({ now: () => 0 });
  client.load(
    board(),
    Array.from({ length: 10 }, () => queued(transaction(nextId(), ...operations))),
  );

  const batches: SentTransaction[][] = [];
  for (let batch = client.nextBatch(); batch !== null; batch = client.nextBatch()) {
    batches.push(batch);
    client.receive({
      type: 'results',
      results: batch.map(({ id }) => ({
        ...{ transaction: id, status: 'rejected' as const, reason: 'invalid' as const },
      })),
    });
  }

  const bytes = batches.map((transactions) =>
    Buffer.byteLength(JSON.stringify({ type: 'transactions', transactions })),
  );
  expect(Math.max(...bytes)).toBeLessThanOrEqual(limits.messageBytes);
  expect(batches.flat()).toHaveLength(10);
});

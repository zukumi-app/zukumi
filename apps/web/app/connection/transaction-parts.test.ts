import { limits, type Operation } from '@zukumi/model';
import { expect, it } from 'vitest';
import { transactionParts } from './transaction-parts';

const remove = (index: number): Operation => ({ op: 'delete', object: String(index) });
const write = (index: number, length: number): Operation => ({
  op: 'text',
  object: String(index),
  field: 'text',
  generation: 'generation',
  update: 'A'.repeat(length),
});

it('with a small change should keep it in one piece', () => {
  expect(transactionParts([remove(1), remove(2)])).toEqual([[remove(1), remove(2)]]);
  expect(transactionParts([])).toEqual([]);
});

it('with more operations than allowed should continue in a second part', () => {
  const operations = Array.from({ length: limits.operationsPerTransaction + 1 }, (_, i) =>
    remove(i),
  );

  expect(transactionParts(operations).map(({ length }) => length)).toEqual([
    limits.operationsPerTransaction,
    1,
  ]);
});

it('with large texts should stay below the size of a message and keep the order', () => {
  const operations = Array.from({ length: 40 }, (_, index) => write(index, 60_000));

  const parts = transactionParts(operations);

  expect(Math.max(...parts.map((part) => JSON.stringify(part).length))).toBeLessThan(
    limits.messageBytes,
  );
  expect(parts.flat()).toEqual(operations);
});

it('with many short texts should respect their number per transaction', () => {
  const operations = Array.from({ length: 201 }, (_, index) => write(index, 8));

  expect(transactionParts(operations)).toHaveLength(2);
});

import { limits, type Operation } from '@zukumi/model';
import { expect, it } from 'vitest';
import { textsIn, transactionParts } from './transaction-parts';

const remove = (index: number): Operation => ({ op: 'delete', object: String(index) });
const write = (index: number, length: number, field = 'text'): Operation => ({
  op: 'text',
  object: String(index),
  field,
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

it('OBJ-06 AK4: with lines replaced by their pieces should never part a line from its pieces', () => {
  const piece = (index: number): Operation => write(index, 200_000);
  const line = (index: number): Operation[] => [
    remove(index),
    piece(index + 100),
    piece(index + 200),
  ];

  const parts = transactionParts([...line(1), ...line(2), ...line(3)], true);

  expect(parts).toEqual([line(1), line(2), line(3)]);
});

it('with cells of one table in two parts should give each part only its own texts', () => {
  const cell = (field: string): Operation => write(1, 4, field);
  const text = (field: string) => ({
    ...{ object: '1', field, content: { type: 'doc' as const, content: [] } },
  });

  expect(textsIn([cell('a')], [text('a'), text('b')])).toEqual([text('a')]);
});

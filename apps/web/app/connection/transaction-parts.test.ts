import {
  creationLike,
  kinds,
  limits,
  type ConnectorEnd,
  type Id,
  type Operation,
} from '@zukumi/model';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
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

it('with a change in several parts should measure each operation only once', () => {
  const operations = Array.from({ length: limits.operationsPerTransaction + 1 }, (_, i) =>
    remove(i),
  );
  const writing = vi.spyOn(JSON, 'stringify');

  transactionParts(operations);

  const times = writing.mock.calls.length;
  writing.mockRestore();
  expect(times).toBe(operations.length);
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

describe('objects that refer to others', () => {
  const place = { x: 0, y: 0, order: 'V00000' } as const;
  const note = (object: Id, parent: Id | null = null): Operation =>
    creationLike({ kind: 'note', props: { ...kinds.note.defaults(), ...place, parent } }, object);
  const frame = (object: Id): Operation =>
    creationLike({ kind: 'frame', props: { ...kinds.frame.defaults(), ...place } }, object);
  const connector = (object: Id, target: Id): Operation => {
    const start: ConnectorEnd = { object: target, anchor: null, x: 0, y: 0 };
    const props = { ...kinds.connector.defaults(), ...place, start };
    return creationLike({ kind: 'connector', props }, object);
  };
  const others = Array.from({ length: limits.operationsPerTransaction }, () => note(randomUUID()));
  const [first, second, third] = [randomUUID(), randomUUID(), randomUUID()];

  it.each<[string, Operation[], [Id, Id][]]>([
    [
      'a connector below its shape',
      [connector(first, second), ...others, note(second)],
      [[first, second]],
    ],
    ['a note below its frame', [note(first, second), ...others, frame(second)], [[first, second]]],
    [
      'a connector below a note below its frame',
      [connector(first, second), note(second, third), ...others, frame(third)],
      [
        [first, second],
        [second, third],
      ],
    ],
  ])(
    'OBJ-04 AK7: with %s in a large change should create what it refers to first',
    (_, all, links) => {
      const parts = transactionParts(all);

      const created = parts.flat().map(({ object }) => object);
      const isInOrder = links.map(([from, to]) => created.indexOf(to) < created.indexOf(from));
      expect(parts.length).toBeGreaterThan(1);
      expect(isInOrder).not.toContain(false);
      expect(created).toHaveLength(all.length);
    },
  );

  it('with two connectors that refer to each other should still keep every one of them', () => {
    const all = [connector(first, second), ...others, connector(second, first)];

    expect(new Set(transactionParts(all).flat())).toEqual(new Set(all));
  });
});

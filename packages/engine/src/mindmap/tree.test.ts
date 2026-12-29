import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { intersects } from '../geometry.ts';
import { arrangeTree, type Topic } from './tree.ts';

const seed = 20_261_223;
const place = { x: 0, y: 0 };

function topic(id: string, branch: string | null, values: Partial<Topic> = {}): Topic {
  return {
    id,
    branch,
    rank: id,
    side: 'right',
    collapsed: false,
    density: 'compact',
    width: 100,
    height: 40,
    ...values,
  };
}

const root = topic('root', null);

/** Every topic belongs to one before it. */
const anyTopics = fc
  .array(
    fc.record({
      parent: fc.nat(1_000),
      width: fc.integer({ min: 20, max: 200 }),
      height: fc.integer({ min: 20, max: 120 }),
      collapsed: fc.nat(9).map((number) => number === 0),
      side: fc.constantFrom('left', 'right'),
    }),
    { maxLength: 40 },
  )
  .map((entries) =>
    entries.map(({ parent, ...values }, index) => {
      const branch = parent % (index + 1);
      return topic(`t${String(index)}`, branch === 0 ? 'root' : `t${String(branch - 1)}`, values);
    }),
  );

it('OBJ-11 AK1: with two topics should place them to the right, level with the root', () => {
  const { rects } = arrangeTree(root, place, [topic('a', 'root'), topic('b', 'root')]);

  expect(rects.get('a')).toEqual({ x: 148, y: -26, width: 100, height: 40 });
  expect(rects.get('b')).toEqual({ x: 148, y: 26, width: 100, height: 40 });
});

it('OBJ-11 AK1: with topics on both sides should centre each side on its own', () => {
  const topics = [
    topic('a', 'root', { side: 'left', width: 70 }),
    topic('b', 'root'),
    topic('c', 'root'),
  ];

  const { rects } = arrangeTree(root, place, topics);

  expect(rects.get('a')).toEqual({ x: -118, y: 0, width: 70, height: 40 });
  expect([rects.get('b')?.y, rects.get('c')?.y]).toEqual([-26, 26]);
});

it('OBJ-11 AK2: with a deeper topic should follow the side of its branch', () => {
  const topics = [topic('a', 'root', { side: 'left' }), topic('a1', 'a', { side: 'right' })];

  const { rects } = arrangeTree(root, place, topics);

  expect(rects.get('a1')?.x).toBe(-296);
});

it('OBJ-11 AK1: with ranks should order topics by them, then by id', () => {
  const topics = [
    topic('c', 'root', { rank: 'V00001' }),
    topic('b', 'root', { rank: 'V00001' }),
    topic('a', 'root', { rank: 'V00002' }),
  ];

  const { rects } = arrangeTree(root, place, topics);

  const order = [...rects].sort(([, a], [, b]) => a.y - b.y).map(([id]) => id);
  expect(order.filter((id) => id !== 'root')).toEqual(['b', 'c', 'a']);
});

it('OBJ-11 AK1: with a large branch should make room for it between its neighbours', () => {
  const topics = [
    topic('a', 'root'),
    topic('b', 'root'),
    topic('c', 'root'),
    ...['b1', 'b2', 'b3'].map((id) => topic(id, 'b')),
  ];

  const { rects } = arrangeTree(root, place, topics);

  expect(rects.get('b1')?.y).toBe((rects.get('a')?.y ?? NaN) + 40 + 12);
  expect(rects.get('c')?.y).toBe((rects.get('b3')?.y ?? NaN) + 40 + 12);
});

it('OBJ-11 AK2: with a collapsed topic should hide its branch and count it', () => {
  const topics = [
    topic('a', 'root', { collapsed: true }),
    topic('a1', 'a'),
    topic('a2', 'a'),
    topic('a11', 'a1'),
  ];

  const { rects, hidden } = arrangeTree(root, place, topics);

  expect([...rects.keys()]).toEqual(['root', 'a']);
  expect([...hidden]).toEqual([['a', 3]]);
});

it('OBJ-11 AK2: with a collapsed topic without a branch should not name a number', () => {
  const { hidden } = arrangeTree(root, place, [topic('a', 'root', { collapsed: true })]);

  expect(hidden.size).toBe(0);
});

it('OBJ-11 AK1: with a topic of another mind map should leave it out', () => {
  const { rects } = arrangeTree(root, place, [topic('a', 'elsewhere')]);

  expect([...rects.keys()]).toEqual(['root']);
});

it('OBJ-11 AK1: with a new topic should keep the root in its place', () => {
  const { rects } = arrangeTree(root, { x: 30, y: 50 }, [topic('a', 'root'), topic('b', 'a')]);

  expect(rects.get('root')).toEqual({ x: 30, y: 50, width: 100, height: 40 });
});

it('OBJ-11 AK1: with any mind map should not let topics overlap', async () => {
  await fc.assert(
    fc.property(anyTopics, (topics) => {
      const rects = [...arrangeTree(root, place, topics).rects.values()];
      const overlaps = rects.flatMap((rect, index) =>
        rects.slice(index + 1).filter((other) => intersects(rect, other)),
      );
      expect(overlaps).toEqual([]);
    }),
    { seed, numRuns: 100 },
  );
});

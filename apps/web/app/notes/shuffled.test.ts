import { expect, it } from 'vitest';
import { shuffled } from './shuffled';

it('NOT-12 AK2: with a shuffle should keep every item once and leave the original alone', () => {
  const items = ['a', 'b', 'c', 'd'];

  const result = shuffled(items, () => 0);

  expect(result).toEqual(['b', 'c', 'd', 'a']);
  expect(items).toEqual(['a', 'b', 'c', 'd']);
});

it('with chance always choosing the last should change nothing', () => {
  expect(shuffled(['a', 'b', 'c'], (limit) => limit - 1)).toEqual(['a', 'b', 'c']);
});

it('WRK-10 AK1: with many shuffles should bring every order equally often', () => {
  const runs = 24_000;
  const counts = new Map<string, number>();

  for (let run = 0; run < runs; run += 1) {
    const order = shuffled(['a', 'b', 'c', 'd']).join('');
    counts.set(order, (counts.get(order) ?? 0) + 1);
  }

  const expected = runs / 24;
  const deviation = [...counts.values()].reduce(
    (sum, count) => sum + (count - expected) ** 2 / expected,
    0,
  );
  expect(counts.size).toBe(24);
  // Chi-square with 23 degrees of freedom. A fair shuffle exceeds this once in a billion runs.
  expect(deviation).toBeLessThan(90);
});

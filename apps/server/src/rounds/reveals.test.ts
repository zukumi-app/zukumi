import { expect, it } from 'vitest';
import { shuffled } from './reveals.ts';

const items = ['a', 'b', 'c'];

it('WRK-05 AK3: with notes shuffled should keep each of them once', () => {
  expect(shuffled(items).toSorted()).toEqual(items);
  expect(items).toEqual(['a', 'b', 'c']);
});

it('WRK-05 AK3: with notes shuffled many times should bring each of them to every place', () => {
  const drawn = Array.from({ length: 900 }, () => shuffled(items));

  const times = items.flatMap((item) =>
    items.map((_, place) => drawn.filter((order) => order[place] === item).length),
  );
  // About 300 each. So far off happens less than once in a billion runs.
  expect(Math.min(...times)).toBeGreaterThan(200);
});

import { expect, it } from 'vitest';
import { curlOf } from './curl.ts';

const ids = Array.from(
  { length: 1_000 },
  (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
);

it('NOT-14 AK3: with the same note should always bend the same way', () => {
  const [id = ''] = ids;

  expect(curlOf(id)).toEqual(curlOf(id));
});

it('NOT-14 AK3: with ids that differ in their last digits should bend differently', () => {
  const curls = new Set(ids.map((id) => JSON.stringify(curlOf(id))));

  expect(curls.size).toBeGreaterThan(950);
});

it('NOT-14 AK2: with any note should lift one corner clearly and the other one less', () => {
  const corners = ids.map(curlOf).map(({ left, right }) => [left, right].sort((a, b) => a - b));

  const lower = corners.map(([first = NaN]) => first);
  const higher = corners.map(([, second = NaN]) => second);
  expect([Math.min(...lower), Math.max(...lower)]).toEqual([
    expect.closeTo(0.1, 1),
    expect.closeTo(0.6, 1),
  ]);
  expect([Math.min(...higher), Math.max(...higher)]).toEqual([
    expect.closeTo(0.75, 1),
    expect.closeTo(1, 1),
  ]);
});

it('NOT-14 AK3: with many notes should lift the left and the right corner equally often', () => {
  const leftHigher = ids.map(curlOf).filter(({ left, right }) => left > right);

  expect(leftHigher.length).toBeGreaterThan(400);
  expect(leftHigher.length).toBeLessThan(600);
});

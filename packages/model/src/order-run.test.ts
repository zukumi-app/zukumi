import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { limits } from './limits.ts';
import { orderRun } from './order-run.ts';
import { orderBetween, orderPattern } from './order.ts';

const seed = 20_261_223;
/** Short enough to leave room for keys in between. */
const key = fc.stringMatching(orderPattern).filter(({ length }) => length <= 40);

function isAscending(keys: readonly string[]): boolean {
  return keys.every((each, index) => index === 0 || (keys[index - 1] ?? '') < each);
}

it('ZFL-08 AK3: with any two neighbours should return valid ascending keys between them', async () => {
  await fc.assert(
    fc.property(key, key, fc.integer({ min: 1, max: 200 }), (one, other, count) => {
      fc.pre(one !== other);
      const [below, above] = one < other ? [one, other] : [other, one];
      const keys = orderRun(below, above, count);
      expect(keys).toHaveLength(count);
      expect(keys.every((each) => orderPattern.test(each))).toBe(true);
      expect(isAscending([below, ...keys, above])).toBe(true);
    }),
    { seed, numRuns: 500 },
  );
});

it('ZFL-08 AK3: with 64 keys between two adjacent layers should need two more characters', () => {
  const keys = orderRun('V00000', 'V00001', 64);

  expect(Math.max(...keys.map((each) => each.length))).toBe(8);
});

it('ZFL-08 AK3: with 5,000 insertions at one place and spreading should keep keys in order', () => {
  const reach = 32;
  let keys = orderRun(null, null, 100);
  for (let count = 0; count < 5_000; count += 1) {
    const place = 50;
    const [below = null, above = null] = [keys[place - 1], keys[place]];
    const inserted = orderBetween(below, above);
    keys = keys.toSpliced(place, 0, inserted);
    if (inserted.length > 48 || inserted === below || inserted === above) {
      const [start, end] = [place - reach, place + 1 + reach];
      const spread = orderRun(keys[start - 1] ?? null, keys[end] ?? null, end - start);
      keys = keys.toSpliced(start, end - start, ...spread);
    }
  }

  expect(keys).toHaveLength(5_100);
  expect(isAscending(keys)).toBe(true);
  expect(Math.max(...keys.map((each) => each.length))).toBeLessThanOrEqual(limits.orderCharacters);
});

it('with an open upper end should continue in whole layers', () => {
  expect(orderRun('V00000A', null, 3)).toEqual(['V00001', 'V00002', 'V00003']);
});

it('with an open lower end should end right below the neighbour', () => {
  expect(orderRun(null, 'V00003', 3)).toEqual(['V00000', 'V00001', 'V00002']);
});

it('with an empty board should begin like a single key', () => {
  expect(orderRun(null, null, 2)).toEqual([orderBetween(null, null), 'V00001']);
});

it('with too few layers left at the lower end should use the space between them', () => {
  const keys = orderRun(null, '000001', 64);

  expect(isAscending(['000000', ...keys, '000001'])).toBe(true);
});

it('with the highest layer below should still return ascending keys', () => {
  const keys = orderRun('zzzzzz', null, 1_000);

  expect(isAscending(['zzzzzz', ...keys])).toBe(true);
  expect(keys.every((each) => orderPattern.test(each))).toBe(true);
});

it('with equal neighbours should repeat their key', () => {
  expect(orderRun('V00000', 'V00000', 2)).toEqual(['V00000', 'V00000']);
});

it('with a count of zero should return nothing', () => {
  expect(orderRun('V00000', 'V00001', 0)).toEqual([]);
});

it('with swapped neighbours should throw', () => {
  expect(() => orderRun('V00001', 'V00000', 1)).toThrow(RangeError);
});

import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { limits } from './limits.ts';
import { orderBetween, orderPattern } from './order.ts';

const seed = 20_261_223;
const lowest = '000000';
const highest = 'z'.repeat(limits.orderCharacters);

it('with an empty board should return a valid key', () => {
  expect(orderBetween(null, null)).toMatch(orderPattern);
});

it('with 20,000 objects placed on top of each other should keep keys short and ascending', () => {
  const keys = [orderBetween(null, null)];
  for (let count = 1; count < 20_000; count += 1)
    keys.push(orderBetween(keys.at(-1) ?? null, null));

  expect(keys.toSorted()).toEqual(keys);
  expect(new Set(keys).size).toBe(keys.length);
  expect(Math.max(...keys.map((key) => key.length))).toBe(6);
});

it('with an open lower end should return a key below', () => {
  expect(orderBetween(null, 'V00000') < 'V00000').toBe(true);
});

it('with the lowest key above should return the same key', () => {
  expect(orderBetween(null, lowest)).toBe(lowest);
});

it('with the highest key below should return a valid key instead of failing', () => {
  expect(orderBetween(highest, null)).toBe(highest);
});

it('with the greatest whole number below should extend the key', () => {
  const key = orderBetween('zzzzzz', null);

  expect(key > 'zzzzzz').toBe(true);
  expect(key).toMatch(orderPattern);
});

it('with equal neighbours should return their key', () => {
  expect(orderBetween('V00000', 'V00000')).toBe('V00000');
});

it('with swapped neighbours should throw', () => {
  expect(() => orderBetween('V00001', 'V00000')).toThrow(RangeError);
});

it.each(['', 'V', 'V000000', 'V0000-', `V00000${'1'.repeat(59)}`])(
  'with the invalid key "%s" should throw instead of searching without end',
  (key) => {
    expect(() => orderBetween(key, null)).toThrow(RangeError);
  },
);

it('with any insertions should keep every key valid and in order', async () => {
  await fc.assert(
    fc.property(fc.array(fc.nat(), { maxLength: 400, size: 'max' }), (places) => {
      const keys: string[] = [];
      for (const place of places) {
        const index = place % (keys.length + 1);
        keys.splice(index, 0, orderBetween(keys[index - 1] ?? null, keys[index] ?? null));
      }
      expect(keys.toSorted()).toEqual(keys);
      expect(keys.every((key) => orderPattern.test(key))).toBe(true);
    }),
    { seed, numRuns: 100 },
  );
});

it('with insertions always at the same place should stay within the longest key', () => {
  let above = 'V00001';
  for (let count = 0; count < 1_000; count += 1) above = orderBetween('V00000', above);

  expect(above).toMatch(orderPattern);
  expect(above >= 'V00000').toBe(true);
});

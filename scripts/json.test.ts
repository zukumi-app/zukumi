import { expect, it } from 'vitest';
import { hasAll, isNumber, listOf, parseJson, recordOf } from './json.ts';

it('with JSON that looks as expected should return it', () => {
  const sizes = parseJson('{"a":[1,2],"b":[]}', recordOf(listOf(isNumber)), 'The list');

  expect(sizes).toEqual({ a: [1, 2], b: [] });
});

it.each([
  [{ from: 1, to: null }, true],
  [{ from: 1 }, false],
  [['from', 'to'], false],
])('with %o should tell whether all names are there', (value, isExpected) => {
  expect(hasAll<{ from: unknown; to: unknown }>(value, ['from', 'to'])).toBe(isExpected);
});

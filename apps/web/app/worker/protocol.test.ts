import { expect, it } from 'vitest';
import { isBatch, isShare } from './protocol';

const listOf = (length: number) => Array.from({ length }, () => 1);

it.each<[string, unknown, boolean]>([
  ['as many as agreed', listOf(250), true],
  ['one more', listOf(251), false],
  ['another collection', new Set([1]), false],
  ['something that only has a length', { length: 1 }, false],
])('with %s should know whether a worker may give it', (_, items, expected) => {
  expect(isBatch(items)).toBe(expected);
});

it.each<[string, unknown, boolean]>([
  ['the start', 0, true],
  ['the end', 1, true],
  ['less than nothing', -1, false],
  ['more than everything', Number.POSITIVE_INFINITY, false],
  ['a calculation that has failed', Number.NaN, false],
  ['a text', '0.5', false],
  ['a list', [[0.5]], false],
  ['nothing', null, false],
])('with %s should know whether it says how far a worker is', (_, share, expected) => {
  expect(isShare(share)).toBe(expected);
});

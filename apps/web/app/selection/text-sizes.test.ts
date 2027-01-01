import { expect, it } from 'vitest';
import {
  listedSizes,
  nextListedSize,
  nextTextSize,
  readableSize,
  textSizeFrom,
} from './text-sizes';

it.each([
  ['a whole number', '21', 21],
  ['a comma', '10,5', 11],
  ['a point', '10.5', 11],
  ['more digits than anybody sees', '10.4999', 10],
  ['the smallest', '8', 8],
  ['the largest', '400', 400],
  ['less than the smallest', '7.4', null],
  ['more than the largest', '401', null],
  ['a unit', '12px', null],
  ['a sign in front', '-12', null],
  ['nothing', ' ', null],
])('with %s should read the size if a text can have it', (_case, typed, expected) => {
  expect(textSizeFrom(typed)).toBe(expected);
});

it.each([
  ['a size between two numbers', 33.43453, 33],
  ['the size of the whole', null, null],
  ['several sizes', undefined, undefined],
])('with %s should show a whole number, if any', (_case, size, expected) => {
  expect(readableSize(size)).toBe(expected);
});

it('with a smaller limit should accept nothing above it', () => {
  expect(textSizeFrom('40', 40)).toBe(40);
  expect(textSizeFrom('41', 40)).toBeNull();
});

it.each([
  [18, 1, 19],
  [18, -1, 17],
  [18.5, 1, 19],
  [18.5, -1, 18],
  [8, -1, null],
  [72, 1, null],
  [undefined, 1, null],
  [18, 10, 28],
  [18, -10, 8],
  [70, 10, 72],
  [72, 10, null],
] as const)('from size %s by %i should lead to %s', (size, by, expected) => {
  expect(nextTextSize(size, by, 72)).toBe(expected);
});

it.each([72, 96] as const)('with a list up to %i should fill three rows of four', (largest) => {
  const sizes = listedSizes(largest);

  expect(sizes).toHaveLength(12);
  expect(sizes.at(-1)).toBe(largest);
});

it.each([
  [14, 1, 16],
  [14, -1, 12],
  [15, 1, 16],
  [15, -1, 14],
  [72, 1, null],
  [120, 1, null],
  [120, -1, 72],
  [listedSizes(72)[0] ?? 0, -1, null],
] as const)(
  'from size %s by one step of %i should lead to %s of the list',
  (size, by, expected) => {
    expect(nextListedSize(size, by, 72)).toBe(expected);
  },
);

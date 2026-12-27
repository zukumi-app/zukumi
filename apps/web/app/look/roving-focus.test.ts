import { expect, it } from 'vitest';
import { nextIndex } from './roving-focus';

it.each([
  ['ArrowRight', 0, 1],
  ['ArrowRight', 2, 0],
  ['ArrowLeft', 0, 2],
  ['Home', 2, 0],
  ['End', 0, 2],
  ['a', 1, null],
])('BAR-04 AK2: with %s on item %i of three should lead to %s', (key, index, next) => {
  expect(nextIndex(key, index, 3)).toBe(next);
});

it.each([
  ['ArrowDown', 0, 5],
  ['ArrowDown', 6, 1],
  ['ArrowDown', 3, 3],
  ['ArrowUp', 6, 1],
  ['ArrowUp', 1, 6],
  ['ArrowUp', 3, 3],
  ['ArrowRight', 4, 5],
])(
  'BAR-04 AK2: with %s on item %i of eight in rows of five should lead to %i',
  (key, index, next) => {
    expect(nextIndex(key, index, 8, 5)).toBe(next);
  },
);

it.each([
  ['ArrowDown', 2, 0],
  ['ArrowUp', 0, 2],
])('BAR-04 AK2: with %s on item %i of a single row should lead to %i', (key, index, next) => {
  expect(nextIndex(key, index, 3)).toBe(next);
});

import { expect, it } from 'vitest';
import { nextPlace } from './choice-keys';

const rows = [
  { size: 3, chosen: 2 },
  { size: 2, chosen: -1 },
  { size: 4, chosen: 1 },
];

it.each([
  ['ArrowRight', { row: 0, index: 2 }, { row: 0, index: 0 }],
  ['ArrowLeft', { row: 0, index: 0 }, { row: 0, index: 2 }],
  ['End', { row: 2, index: 0 }, { row: 2, index: 3 }],
  ['ArrowDown', { row: 0, index: 0 }, { row: 1, index: 0 }],
  ['ArrowDown', { row: 0, index: 2 }, { row: 1, index: 1 }],
  ['ArrowDown', { row: 1, index: 1 }, { row: 2, index: 1 }],
  ['ArrowDown', { row: 2, index: 3 }, { row: 0, index: 2 }],
  ['ArrowUp', { row: 0, index: 1 }, { row: 2, index: 1 }],
  ['a', { row: 0, index: 1 }, null],
])('BAR-04 AK2: with %s at %o of several rows should lead to %o', (key, from, to) => {
  expect(nextPlace(key, rows, from)).toEqual(to);
});

it.each([
  ['ArrowDown', 0, 1],
  ['ArrowUp', 0, 2],
  ['ArrowRight', 2, 0],
])('BAR-04 AK2: with %s on choice %i of a single row should lead to %i', (key, index, next) => {
  expect(nextPlace(key, [{ size: 3, chosen: -1 }], { row: 0, index })).toEqual({
    row: 0,
    index: next,
  });
});

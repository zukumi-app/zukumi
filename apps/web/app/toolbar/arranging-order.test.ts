import { expect, it } from 'vitest';
import { arranged, comesOff, followed, placeAt, shiftOf } from './arranging-order';

it('PER-03: with a tool pulled across the bar should follow a little, and all the way once it comes off', () => {
  expect([followed(20, true), followed(-20, true)]).toEqual([6, -6]);
  expect([comesOff(63), comesOff(-64)]).toEqual([false, true]);
  expect(followed(-90, true)).toBe(-90);
});

it('PER-03: with the tool for selecting pulled far away should keep holding it back', () => {
  expect(followed(200, false)).toBe(60);
});

it.each([
  [5, 0],
  [120, 1],
  [500, 3],
])('PER-03: with the centre at %i should take place %i among the others', (center, place) => {
  expect(placeAt(center, [100, 200, 300])).toBe(place);
});

it('PER-03: with a tool moved should let exactly those between make room', () => {
  expect([0, 1, 2, 3].map((index) => shiftOf(index, 0, 2))).toEqual([0, -1, -1, 0]);
  expect([0, 1, 2, 3].map((index) => shiftOf(index, 3, 1))).toEqual([0, 1, 1, 0]);
});

it('PER-03: with tools that do not show here should keep them where they are', () => {
  const chosen = ['select', 'note', 'laser', 'text', 'shape'];

  const order = arranged(chosen, ['select', 'note', 'text', 'shape'], 'shape', 1);

  expect(order).toEqual(['select', 'shape', 'laser', 'note', 'text']);
});

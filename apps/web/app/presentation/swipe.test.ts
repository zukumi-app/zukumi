import { expect, it } from 'vitest';
import { swipeOf } from './swipe';

it.each([
  ['a swipe to the left', { x: -80, y: 10 }, 1],
  ['a swipe to the right', { x: 80, y: -10 }, -1],
  ['a tap', { x: 3, y: 2 }, 1],
  ['a short way', { x: -30, y: 0 }, null],
  ['a slanted way', { x: -80, y: 60 }, null],
  ['a way down', { x: 0, y: 90 }, null],
] as const)('WRK-11 AK5: with %s should turn the page as expected', (_case, to, expected) => {
  expect(swipeOf({ x: 0, y: 0 }, to)).toBe(expected);
});

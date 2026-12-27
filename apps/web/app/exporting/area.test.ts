import { expect, it } from 'vitest';
import { between, middleOf, moved, withSides, type Side } from './area';

const rect = { x: 10, y: 20, width: 100, height: 50 };

it.each([
  ['the lower right', { x: 10, y: 20 }, { x: 110, y: 70 }],
  ['the upper left', { x: 110, y: 70 }, { x: 10, y: 20 }],
  ['the upper right', { x: 10, y: 70 }, { x: 110, y: 20 }],
])('SVE-05 AK4: with an area drawn to %s should be the same area', (_way, first, second) => {
  expect(between(first, second)).toEqual(rect);
});

it('SVE-05 AK4: with an area moved should keep its size', () => {
  expect(moved(rect, { x: -30, y: 5 })).toEqual({ x: -20, y: 25, width: 100, height: 50 });
});

it.each<[string, Side[], { x: number; y: number }, object]>([
  ['the right side', ['right'], { x: 150, y: 0 }, { x: 10, y: 20, width: 140, height: 50 }],
  ['the left side', ['left'], { x: 0, y: 0 }, { x: 0, y: 20, width: 110, height: 50 }],
  ['a corner', ['right', 'bottom'], { x: 60, y: 30 }, { x: 10, y: 20, width: 50, height: 10 }],
  ['a side beyond the opposite one', ['left'], { x: 500, y: 0 }, { ...rect, x: 102, width: 8 }],
  ['the top beyond the bottom', ['top'], { x: 0, y: 500 }, { ...rect, y: 62, height: 8 }],
])('SVE-05 AK4: with %s pulled should follow it', (_case, chosen, to, expected) => {
  expect(withSides(rect, chosen, to, 8)).toEqual(expected);
});

it('SVE-05 AK4: with the keyboard should begin in the middle of what is visible', () => {
  expect(middleOf({ x: -400, y: -300, width: 800, height: 600 })).toEqual({
    x: -200,
    y: -150,
    width: 400,
    height: 300,
  });
});

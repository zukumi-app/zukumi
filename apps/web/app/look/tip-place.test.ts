import { expect, it } from 'vitest';
import { placeTip } from './tip-place';

const page = { width: 800, height: 600 };
const tip = { width: 100, height: 24 };

it.each([
  ['above', 'top', { x: 350, y: 270 }],
  ['below', 'bottom', { x: 350, y: 346 }],
  ['to the left', 'left', { x: 274, y: 308 }],
  ['to the right', 'right', { x: 426, y: 308 }],
] as const)('with room %s should stand there', (_case, side, expected) => {
  const anchor = { x: 380, y: 300, width: 40, height: 40 };

  expect(placeTip(anchor, tip, page, side)).toEqual(expected);
});

it('with no room above should stand below', () => {
  expect(placeTip({ x: 380, y: 10, width: 40, height: 40 }, tip, page, 'top').y).toBe(56);
});

it('with an element at the edge should stay within the page', () => {
  expect(placeTip({ x: 770, y: 300, width: 30, height: 40 }, tip, page, 'top').x).toBe(692);
});

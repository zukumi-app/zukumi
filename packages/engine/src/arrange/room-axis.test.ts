import type { Rect } from '@zukumi/model';
import { expect, it } from 'vitest';
import { roomAxisAt } from './room-axis.ts';

const noteAt = (x: number, y: number): Rect => ({ x, y, width: 200, height: 200 });
/** Two rows of three, 40 apart. */
const rows = [0, 240].flatMap((y) => [0, 240, 480].map((x) => noteAt(x, y)));

it.each([
  ['between two in a row', { x: 220, y: 100 }, 'x'],
  ['between two rows', { x: 100, y: 220 }, 'y'],
  ['on the left half of an object, close to its neighbour', { x: 245, y: 100 }, 'x'],
  ['on the upper half of an object, close to the one above', { x: 340, y: 245 }, 'y'],
  ['before the first in a row', { x: -30, y: 100 }, 'x'],
  ['above the first in a column', { x: 100, y: -30 }, 'y'],
  ['below everything', { x: 300, y: 900 }, 'x'],
  ['right of everything', { x: 900, y: 100 }, 'y'],
  ['behind everything', { x: 900, y: 900 }, 'x'],
] as const)(
  'ZFL-14 AK5: with a point %s should choose the way things move',
  (...[, point, axis]) => {
    expect(roomAxisAt(point, rows)).toBe(axis);
  },
);

it('ZFL-14 AK5: with a board without objects should make room sideways', () => {
  expect(roomAxisAt({ x: 0, y: 0 }, [])).toBe('x');
});

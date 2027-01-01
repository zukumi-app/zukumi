import { expect, it } from 'vitest';
import { roomySide } from './roomy-side';

const board = { y: 50, height: 600 };
/** Leaves 132 above and 382 below. */
const high = { y: 200, height: 50 };
/** Leaves 382 above and 132 below. */
const low = { y: 450, height: 50 };

it.each([
  ['room above', { side: 'top', needed: 132, button: high }, 'top'],
  ['too little room above', { side: 'top', needed: 133, button: high }, 'bottom'],
  ['too little room below', { side: 'bottom', needed: 133, button: low }, 'top'],
  ['too little room anywhere, more below', { side: 'top', needed: 500, button: high }, 'bottom'],
  ['too little room anywhere, more above', { side: 'top', needed: 500, button: low }, 'top'],
] as const)(
  'with %s should open where most of the panel is in view',
  (_case, { side, needed, button }, expected) => {
    expect(roomySide(side, needed, button, board)).toBe(expected);
  },
);

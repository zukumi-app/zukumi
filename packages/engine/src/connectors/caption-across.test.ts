import type { PathCommand } from '@zukumi/model';
import { expect, it } from 'vitest';
import { centerOf } from '../geometry.ts';
import { captionMoved } from './caption-moves.ts';
import { captionBox, type CaptionLook, MOST_BESIDE, uncoveredParts } from './captions.ts';
import { courseOf } from './way.ts';

const lineTo = (x: number, y: number) => {
  const way: PathCommand[] = [
    ['M', 0, 0],
    ['L', x, y],
  ];
  return courseOf(way);
};
const level = lineTo(400, 0);
const across: CaptionLook = { size: { width: 80, height: 20 }, direction: 'across' };

it.each([
  ['above a level line', [400, 0], -10, -90],
  ['below a level line', [400, 0], 10, 90],
  ['above a level line to the left', [-400, 0], 10, -90],
  ['below a level line to the left', [-400, 0], -10, 90],
  ['on the right of an upright line', [0, -400], 10, 0],
  ['on the left of an upright line', [0, -400], -10, 0],
  ['above a line falling to the right', [300, 300], -10, -45],
  ['below a line falling to the right', [300, 300], 10, -45],
  ['on a level line where it never was beside it', [400, 0], 0, -90],
] as const)(
  'OBJ-04 AK21: with a text across the line %s should read away from it, but never upside down',
  (...[, [x, y], offset, rotation]) => {
    const box = captionBox(lineTo(x, y), { at: 0.5, offset }, across);

    expect(box.rotation).toBeCloseTo(rotation);
  },
);

it.each([10, 400])(
  'OBJ-04 AK19: with a text across the line and an offset of %d should keep its short edge close',
  (offset) => {
    const { x, y } = centerOf(captionBox(level, { at: 0.5, offset }, across));

    expect(x).toBeCloseTo(200);
    expect(y).toBeCloseTo(40 + Math.min(offset, MOST_BESIDE));
  },
);

it('OBJ-04 AK21: with a text dragged across the line should turn around on the other side only', () => {
  const above = { at: 0.5, offset: -10 };
  const drag = { snap: 14 };

  const onLine = captionMoved(level, across, { ...drag, from: above, to: { x: 200, y: 8 } });
  const below = captionMoved(level, across, { ...drag, from: onLine, to: { x: 200, y: 52 } });

  expect(onLine).toEqual({ at: 0.5, offset: 0, side: 'left' });
  expect(captionBox(level, onLine, across).rotation).toBeCloseTo(-90);
  expect(below).toEqual({ at: 0.5, offset: 12 });
  expect(captionBox(level, below, across).rotation).toBeCloseTo(90);
});

it('OBJ-04 AK19: with a text across the line should interrupt it only as wide as the text is high', () => {
  const place = { at: 0.5, offset: 0 };
  const box = captionBox(level, place, across);

  const [first, second] = uncoveredParts(level, [{ at: place.at, box }], [0, 400]);

  const gap = (second?.[0] ?? 0) - (first?.[1] ?? 0);
  expect(gap).toBeGreaterThanOrEqual(28);
  expect(gap).toBeLessThanOrEqual(30);
});

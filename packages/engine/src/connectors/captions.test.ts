import type { PathCommand } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { BESIDE_GAP, captionMoved, nearestShare } from './caption-moves.ts';
import { captionBox, type CaptionLook, MOST_BESIDE, uncoveredParts } from './captions.ts';
import { centerOf } from '../geometry.ts';
import { courseOf } from './way.ts';

const line = (...points: readonly (readonly [number, number])[]): PathCommand[] =>
  points.map(([x, y], index) => [index === 0 ? 'M' : 'L', x, y]);
const level = courseOf(line([0, 0], [400, 0]));
const upright = courseOf(line([0, 0], [0, 400]));
/** To the right and then down, 400 long each way. */
const corner = courseOf(line([0, 0], [400, 0], [400, 400]));
const size = { width: 80, height: 20 };
const look: CaptionLook = { size, direction: 'level' };
const along: CaptionLook = { size, direction: 'along' };

describe('place of a text', () => {
  it('OBJ-04 AK19: with a text on the line should have its middle there', () => {
    expect(captionBox(level, { at: 0.25, offset: 0 }, look)).toMatchObject({
      x: 60,
      y: -10,
      rotation: 0,
    });
  });

  it.each([
    ['below a level line', level, 6, { x: 100, y: 16 }],
    ['above a level line', level, -6, { x: 100, y: -16 }],
    ['beside an upright line', upright, 6, { x: -46, y: 100 }],
  ])(
    'OBJ-04 AK19: with a text %s should keep the gap, however wide it is',
    (...[, course, offset, at]) => {
      expect(centerOf(captionBox(course, { at: 0.25, offset }, look))).toEqual(at);
    },
  );

  it.each([
    ['level', look],
    ['along', along],
  ] as const)(
    'OBJ-04 AK19: with a %s text saved further away should show it at the largest distance',
    (...[, own]) => {
      const farthest = captionBox(level, { at: 0.25, offset: -MOST_BESIDE }, own);

      expect(captionBox(level, { at: 0.25, offset: -400 }, own)).toEqual(farthest);
      expect(farthest.y + farthest.height).toBe(-MOST_BESIDE);
    },
  );

  it.each([
    ['to the right', [400, 0], 0],
    ['to the left', [-400, 0], 0],
    ['down', [0, 400], -90],
    ['up', [0, -400], -90],
    ['down to the right', [300, 300], 45],
    ['down to the left', [-300, 300], -45],
  ] as const)(
    'OBJ-04 AK21: with a line leading %s should turn the text without putting it upside down',
    (...[, end, rotation]) => {
      const course = courseOf(line([0, 0], end));

      expect(captionBox(course, { at: 0.5, offset: 0 }, along).rotation).toBeCloseTo(rotation);
    },
  );
});

describe('moving a text', () => {
  const onLine = { at: 0.25, offset: 0 };

  it('OBJ-04 AK19: with a drag along the line should move its point', () => {
    const next = captionMoved(level, look, { from: onLine, to: { x: 300, y: 5 }, snap: 14 });

    expect(next).toEqual({ at: 0.75, offset: 0 });
  });

  it('OBJ-04 AK19: with a drag straight away from the line should keep its point', () => {
    const next = captionMoved(level, look, { from: onLine, to: { x: 100, y: -30 }, snap: 14 });

    expect(next).toEqual({ at: 0.25, offset: -20 });
  });

  it('OBJ-04 AK19: with a drag far away should stay close to the line and go along with the pointer', () => {
    const next = captionMoved(level, look, { from: onLine, to: { x: 300, y: 900 }, snap: 14 });

    expect(next).toEqual({ at: 0.75, offset: MOST_BESIDE });
  });

  it('OBJ-04 AK19: with a text beside the line brought back close to it should lie on it again', () => {
    const from = { at: 0.25, offset: -20 };

    const next = captionMoved(level, look, { from, to: { x: 100, y: -9 }, snap: 14 });

    expect(next).toEqual(onLine);
  });

  it('OBJ-04 AK19: with Ctrl should stay beside the line', () => {
    const next = captionMoved(level, look, { from: onLine, to: { x: 100, y: 3 }, snap: 0 });

    expect(next).toEqual({ at: 0.25, offset: BESIDE_GAP });
  });

  it('OBJ-04 AK19: with a drag beyond the end should stop there', () => {
    const next = captionMoved(level, look, { from: onLine, to: { x: 900, y: 0 }, snap: 14 });

    expect(next.at).toBe(1);
  });

  it('OBJ-04 AK19: with a drag past a corner should follow the line around it', () => {
    const next = captionMoved(corner, look, {
      from: { at: 0.4, offset: 0 },
      to: { x: 400, y: 200 },
      snap: 14,
    });

    expect(next).toEqual({ at: 0.75, offset: 0 });
  });

  it('OBJ-04 AK19: with another part of the line closer should still keep its point', () => {
    // Down, to the right, and up again: both upright parts are 100 apart.
    const turning = courseOf(line([0, 0], [0, 400], [100, 400], [100, 0]));

    const { at } = captionMoved(turning, along, {
      from: { at: 0.1, offset: 0 },
      to: { x: 70, y: 90 },
      snap: 14,
    });

    expect(at).toBeCloseTo(0.1);
  });
});

it('OBJ-04 AK18: with a point beside the line should find the closest share of the way', () => {
  expect(nearestShare(corner, { x: 420, y: 100 })).toBeCloseTo(0.625);
});

describe('what is left of the line', () => {
  const coverAt = (at: number, offset = 0) => ({
    at,
    box: captionBox(level, { at, offset }, look),
  });

  it('OBJ-04 AK19: with two texts on the line should interrupt it for each of them', () => {
    const parts = uncoveredParts(level, [coverAt(0.25), coverAt(0.75)], [0, 400]);

    expect(parts.map((part) => part.map(Math.round))).toEqual([
      [0, 55],
      [145, 255],
      [345, 400],
    ]);
  });

  it('OBJ-04 AK19: with texts that overlap should leave nothing between them', () => {
    const parts = uncoveredParts(level, [coverAt(0.5), coverAt(0.6)], [0, 400]);

    expect(parts).toHaveLength(2);
  });

  it('OBJ-04 AK19: with a text as close beside a slanting line as possible should leave it whole', () => {
    const slanting = courseOf(line([0, 0], [300, 300]));
    const box = captionBox(slanting, { at: 0.5, offset: BESIDE_GAP }, look);

    const parts = uncoveredParts(slanting, [{ at: 0.5, box }], [0, 400]);

    expect(parts).toEqual([[0, 400]]);
  });

  it('OBJ-04 AK19: with a text beside one part that lies on another should interrupt that one', () => {
    const box = captionBox(corner, { at: 0.45, offset: 6 }, look);

    const parts = uncoveredParts(corner, [{ at: 0.45, box }], [0, 800]);

    expect(parts).toHaveLength(2);
    expect(parts[1]?.[0]).toBeGreaterThan(400);
  });
});

import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import type { Point } from '../base.ts';
import {
  cornersOf,
  isInTurnedRect,
  outerRectOf,
  resizedTo,
  snapAngle,
  stepAngle,
  turnPoint,
  type Handle,
  type ResizeLimits,
  type TurnedRect,
} from './transform.ts';

const seed = 20_261_223;
const coordinate = thousandths(-10_000, 10_000);
const length = thousandths(1, 5_000);
const angle = thousandths(0, 359);
const point = fc.record({ x: coordinate, y: coordinate });
const turnedRect: fc.Arbitrary<TurnedRect> = fc.record({
  x: coordinate,
  y: coordinate,
  width: length,
  height: length,
  rotation: angle,
  turnsAround: fc.constantFrom('center', 'origin'),
});

/** Evenly spread, unlike floating point numbers, which gather around zero. */
function thousandths(min: number, max: number): fc.Arbitrary<number> {
  return fc.integer({ min: min * 1_000, max: max * 1_000 }).map((value) => value / 1_000);
}

/** Index of the corner that stays, in the order of `cornersOf`. */
const oppositeCorner = { 'top-left': 2, 'top-right': 3, 'bottom-right': 0, 'bottom-left': 1 };
type Corner = keyof typeof oppositeCorner;
const corner = fc.constantFrom<Corner[]>('top-left', 'top-right', 'bottom-right', 'bottom-left');

function rect(values: Partial<TurnedRect> = {}): TurnedRect {
  return { x: 0, y: 0, width: 200, height: 100, rotation: 0, turnsAround: 'center', ...values };
}

function limits(values: Partial<ResizeLimits> = {}): ResizeLimits {
  return {
    keepsRatio: false,
    least: { width: 1, height: 1 },
    most: { width: 100_000, height: 100_000 },
    ...values,
  };
}

function distance(a: Point | undefined, b: Point | undefined): number {
  return a === undefined || b === undefined ? Infinity : Math.hypot(a.x - b.x, a.y - b.y);
}

it('ZFL-06: with a quarter turn should move a point clockwise', () => {
  const turned = turnPoint({ x: 1, y: 0 }, { x: 0, y: 0 }, 90);

  expect(turned.x).toBeCloseTo(0);
  expect(turned.y).toBeCloseTo(1);
});

it('ZFL-06: with any turn there and back should return to the same point', async () => {
  await fc.assert(
    fc.property(point, point, angle, (start, around, degrees) => {
      const back = turnPoint(turnPoint(start, around, degrees), around, -degrees);
      expect(distance(back, start)).toBeLessThan(1e-6);
    }),
    { seed },
  );
});

it('ZFL-06: with a quarter turn should swap width and height of the outer rectangle', () => {
  const outer = outerRectOf(rect({ rotation: 90 }));

  expect(outer.x).toBeCloseTo(50);
  expect(outer.y).toBeCloseTo(-50);
  expect(outer.width).toBeCloseTo(100);
  expect(outer.height).toBeCloseTo(200);
});

it('ZFL-06: with a text should turn around its top left corner', () => {
  const outer = outerRectOf(rect({ rotation: 90, turnsAround: 'origin' }));

  expect(outer.x).toBeCloseTo(-100);
  expect(outer.y).toBeCloseTo(0);
});

it('ZFL-06: with a corner of the box before turning should not hit the turned rectangle', () => {
  expect(isInTurnedRect(rect({ rotation: 45 }), { x: 1, y: 1 })).toBe(false);
});

it('ZFL-06: with any point of a turned rectangle should hit it and lie in the outer one', async () => {
  const share = fc.integer({ min: 1, max: 999 }).map((value) => value / 1_000);
  await fc.assert(
    fc.property(turnedRect, share, share, (turned, shareX, shareY) => {
      const [origin, right, , below] = cornersOf(turned);
      const inside = {
        x: origin.x + shareX * (right.x - origin.x) + shareY * (below.x - origin.x),
        y: origin.y + shareX * (right.y - origin.y) + shareY * (below.y - origin.y),
      };
      const outer = outerRectOf(turned);
      expect(isInTurnedRect(turned, inside)).toBe(true);
      expect(inside.x >= outer.x && inside.x <= outer.x + outer.width).toBe(true);
      expect(inside.y >= outer.y && inside.y <= outer.y + outer.height).toBe(true);
    }),
    { seed },
  );
});

it('ZFL-06 AK1: with a corner should follow the pointer and keep the opposite corner', () => {
  const resized = resizedTo(rect(), 'bottom-right', { x: 300, y: 250 }, limits());

  expect(resized).toMatchObject({ x: 0, y: 0, width: 300, height: 250 });
});

it('ZFL-06 AK1: with an edge should leave the other axis alone', () => {
  const resized = resizedTo(rect(), 'left', { x: -50, y: 400 }, limits());

  expect(resized).toMatchObject({ x: -50, y: 0, width: 250, height: 100 });
});

it('ZFL-06 AK1: with a turned rectangle should measure along its own edges', () => {
  // After a quarter turn the right edge lies at the bottom, at 150.
  const resized = resizedTo(rect({ rotation: 90 }), 'right', { x: 0, y: 200 }, limits());

  expect(resized.width).toBeCloseTo(250);
  expect(resized.height).toBe(100);
});

it('ZFL-06 AK1: with any corner, angle and target should keep the opposite corner in place', async () => {
  await fc.assert(
    fc.property(turnedRect, corner, point, fc.boolean(), (turned, handle, to, keepsRatio) => {
      const resized = resizedTo(turned, handle, to, limits({ keepsRatio }));
      const index = oppositeCorner[handle];
      expect(distance(cornersOf(resized)[index], cornersOf(turned)[index])).toBeLessThan(1e-6);
    }),
    { seed, numRuns: 500 },
  );
});

it('ZFL-06 AK1: with a corner dragged to its own place should change nothing', async () => {
  await fc.assert(
    fc.property(turnedRect, corner, (turned, handle) => {
      const own = cornersOf(turned)[(oppositeCorner[handle] + 2) % 4] ?? { x: NaN, y: NaN };
      const resized = resizedTo(turned, handle, own, limits({ least: { width: 0, height: 0 } }));
      expect(resized.x).toBeCloseTo(turned.x, 6);
      expect(resized.y).toBeCloseTo(turned.y, 6);
      expect(resized.width).toBeCloseTo(turned.width, 6);
      expect(resized.height).toBeCloseTo(turned.height, 6);
    }),
    { seed },
  );
});

it('ZFL-06 AK1: with a corner and a fixed ratio should follow the diagonal', () => {
  const resized = resizedTo(
    rect(),
    'bottom-right',
    { x: 400, y: 200 },
    limits({ keepsRatio: true }),
  );

  expect(resized).toMatchObject({ x: 0, y: 0, width: 400, height: 200 });
});

it('ZFL-06 AK1: with an edge and a fixed ratio should grow evenly across', () => {
  const resized = resizedTo(rect(), 'right', { x: 400, y: 0 }, limits({ keepsRatio: true }));

  expect(resized).toMatchObject({ x: 0, y: -50, width: 400, height: 200 });
});

it.each<Handle>(['top-left', 'left', 'top'])(
  'ZFL-06 AK1: with the handle %s dragged past the opposite side should stop at the least size',
  (handle) => {
    const least = { width: 20, height: 10 };

    const resized = resizedTo(rect(), handle, { x: 900, y: 900 }, limits({ least }));

    expect(resized.x + resized.width).toBe(200);
    expect(resized.y + resized.height).toBe(100);
    expect(Math.min(resized.width / 20, resized.height / 10)).toBe(1);
  },
);

it('NOT-03: with a fixed ratio should stop at the greatest size without changing the ratio', () => {
  const most = { width: 800, height: 300 };

  const resized = resizedTo(
    rect(),
    'bottom-right',
    { x: 5_000, y: 5_000 },
    limits({ keepsRatio: true, most }),
  );

  expect(resized).toMatchObject({ width: 600, height: 300 });
});

it.each([
  [43, 45],
  [48, 45],
  [48.1, 48.1],
  [41.9, 41.9],
  [358, 0],
  [-2, 0],
  [-90, 270],
  [361, 0],
])('ZFL-06: with %d degrees should snap to %d', (degrees, snapped) => {
  expect(snapAngle(degrees)).toBe(snapped);
});

it.each([
  [7, 0],
  [8, 15],
  [52, 45],
  [353, 0],
  [-15, 345],
])('ZFL-06: with Shift and %d degrees should step to %d', (degrees, stepped) => {
  expect(stepAngle(degrees)).toBe(stepped);
});

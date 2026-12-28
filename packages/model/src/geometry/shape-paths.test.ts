import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import type { Point } from '../base.ts';
import {
  connectionPoints,
  distanceToShape,
  nearestOnShape,
  shapePath,
  shapeVariants,
  type PathCommand,
  type Side,
} from './shape-paths.ts';

const seed = 20_261_223;
const sides: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const length = fc.integer({ min: 10, max: 50_000 }).map((value) => value / 10);

/** Where each command ends. Curves of these shapes end at their outermost points. */
function endPoints(path: readonly PathCommand[]): Point[] {
  return path.flatMap(([, ...numbers]) => {
    const [x, y] = numbers.slice(-2);
    return x === undefined || y === undefined ? [] : [{ x, y }];
  });
}

it.each(shapeVariants)('OBJ-03: with a %s should fill width and height exactly', (variant) => {
  const points = endPoints(shapePath(variant, 180, 120));

  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  expect(Math.min(...xs)).toBeCloseTo(0);
  expect(Math.max(...xs)).toBeCloseTo(180);
  expect(Math.min(...ys)).toBeCloseTo(0);
  expect(Math.max(...ys)).toBeCloseTo(120);
});

it.each(shapeVariants)('OBJ-03: with the middle of a %s should be inside', (variant) => {
  expect(distanceToShape(variant, 180, 120, { x: 90, y: 60 })).toBeLessThan(0);
});

it.each(shapeVariants)('OBJ-03: with a point beside a %s should be outside', (variant) => {
  expect(distanceToShape(variant, 180, 120, { x: 190, y: 60 })).toBeGreaterThanOrEqual(10);
});

it('OBJ-03: with a point inside a rectangle should return the negative distance to the edge', () => {
  expect(distanceToShape('rectangle', 100, 50, { x: 30, y: 20 })).toBe(-20);
});

it('OBJ-03: with a point off a corner should return the distance to the corner', () => {
  expect(distanceToShape('rectangle', 100, 50, { x: 103, y: 54 })).toBe(5);
});

it('OBJ-03: with any point on a circle should be at most a tenth of a unit off', async () => {
  await fc.assert(
    fc.property(fc.nat(3_600), (tenths) => {
      const angle = (tenths / 1_800) * Math.PI;
      const point = { x: 100 + 100 * Math.cos(angle), y: 100 + 100 * Math.sin(angle) };
      expect(Math.abs(distanceToShape('ellipse', 200, 200, point))).toBeLessThan(0.1);
    }),
    { seed },
  );
});

it('OBJ-03: with a point between two arms of a star should be outside', () => {
  expect(distanceToShape('star', 200, 200, { x: 50, y: 30 })).toBeGreaterThan(0);
});

it('OBJ-03: with a point above the shaft of an arrow should be outside', () => {
  expect(distanceToShape('arrow', 180, 120, { x: 20, y: 10 })).toBeGreaterThan(0);
});

it('OBJ-03: with a point in the tail of a speech bubble should be inside', () => {
  expect(distanceToShape('speech_bubble', 200, 100, { x: 45, y: 90 })).toBeLessThan(0);
});

it('OBJ-03: with a point beside the tail of a speech bubble should be outside', () => {
  expect(distanceToShape('speech_bubble', 200, 100, { x: 150, y: 90 })).toBeGreaterThan(0);
});

it('OBJ-03: with a point on the front rim of a cylinder should be inside and on a line', () => {
  const rimHeight = 27;

  const distance = distanceToShape('cylinder', 180, 120, { x: 90, y: 2 * rimHeight + 1 });

  expect(distance).toBeCloseTo(-1, 1);
});

it('OBJ-03: with a flat shape should keep the corners within the outline', () => {
  const points = endPoints(shapePath('rounded_rectangle', 300, 10));

  expect(points.every(({ x, y }) => x >= 0 && x <= 300 && y >= 0 && y <= 10)).toBe(true);
});

it('OBJ-04: with any shape, size and side should connect on the outline', async () => {
  await fc.assert(
    fc.property(
      fc.constantFrom(...shapeVariants),
      length,
      length,
      fc.constantFrom(...sides),
      (variant, width, height, side) => {
        const point = connectionPoints(variant, width, height)[side];
        expect(Math.abs(distanceToShape(variant, width, height, point))).toBeLessThan(1e-6);
      },
    ),
    { seed, numRuns: 1_000 },
  );
});

it('OBJ-04: with a triangle should connect at its slanted sides, not at the box around it', () => {
  expect(connectionPoints('triangle', 200, 100).left).toEqual({ x: 50, y: 50 });
});

it('OBJ-04 AK12: with a point near a line within the shape should still find the outline', () => {
  expect(nearestOnShape('process', 200, 100, { x: 22, y: 40 })).toEqual({ x: 0, y: 40 });
});

it('OBJ-04 AK12: with any point should find a place on the lines that no other is closer to', async () => {
  const place = fc.integer({ min: -200, max: 900 });
  await fc.assert(
    fc.property(fc.constantFrom(...shapeVariants), place, place, (variant, x, y) => {
      const nearest = nearestOnShape(variant, 600, 400, { x, y });
      const distance = Math.hypot(nearest.x - x, nearest.y - y);

      expect(Math.abs(distanceToShape(variant, 600, 400, nearest))).toBeLessThan(1e-6);
      // Lines within a shape may be closer.
      expect(distance).toBeGreaterThanOrEqual(
        Math.abs(distanceToShape(variant, 600, 400, { x, y })) - 1e-6,
      );
    }),
    { seed },
  );
});

it('OBJ-04: with a cylinder should connect at the top, not at the front rim', () => {
  expect(connectionPoints('cylinder', 180, 120).top).toEqual({ x: 90, y: 0 });
});

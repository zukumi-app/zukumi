import '../test-support.ts';
import { sides, type PathCommand } from '@zukumi/model';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { distanceToRoute, routeConnector } from './route.ts';
import { courseOf } from './way.ts';

const seed = 20_261_223;
const corner: PathCommand[] = [
  ['M', 0, 0],
  ['L', 100, 0],
  ['L', 100, 50],
];
const curve: PathCommand[] = [
  ['M', 0, 0],
  ['C', 100, 0, 100, 200, 200, 200],
];

it('OBJ-04 AK5: with a way around a corner should count both sides', () => {
  const course = courseOf(corner);

  expect(course.length).toBe(150);
  expect([course.at(30), course.at(120)]).toEqual([
    { x: 30, y: 0 },
    { x: 100, y: 20 },
  ]);
});

it('OBJ-04 AK5: with a part around a corner should keep the corner', () => {
  expect(courseOf(corner).between(80, 110)).toEqual([
    ['M', 80, 0],
    ['L', 100, 0],
    ['L', 100, 10],
  ]);
});

it('OBJ-04 AK5: with a symmetrical curve should find its middle', () => {
  const course = courseOf(curve);

  const middle = course.at(course.length / 2);

  expect(middle.x).toBeCloseTo(100);
  expect(middle.y).toBeCloseTo(100);
});

it('OBJ-04 AK5: with a route with bends should find the middle after half of the length', () => {
  const ends = { startSide: 'right', endSide: 'left' } as const;
  const end = { x: 300, y: 200 };
  const course = courseOf(
    routeConnector({ start: { x: 0, y: 0 }, end, ...ends, obstacles: [], route: 'elbow' }),
  );

  const middle = course.at(course.length / 2);

  expect(middle.x).toBe(150);
  expect(middle.y).toBeCloseTo(100);
});

it('OBJ-04 AK5: with any place on any route should lie on the line that people hit', async () => {
  const place = fc.record({
    x: fc.integer({ min: -900, max: 900 }),
    y: fc.integer({ min: -900, max: 900 }),
  });
  await fc.assert(
    fc.property(
      place,
      fc.constantFrom('straight', 'curved', 'elbow'),
      fc.tuple(fc.constantFrom(...sides, null), fc.constantFrom(...sides, null)),
      fc.integer({ min: 0, max: 100 }),
      (end, route, [startSide, endSide], percent) => {
        const start = { x: 0, y: 0 };
        const way = routeConnector({ start, startSide, end, endSide, obstacles: [], route });
        const course = courseOf(way);
        const point = course.at((percent / 100) * course.length);
        // Hits treat a curve as short straight lines, a quarter of a pixel is not visible.
        expect(distanceToRoute(way, point)).toBeLessThan(route === 'straight' ? 1e-6 : 0.25);
      },
    ),
    { seed, numRuns: 500 },
  );
});

it('OBJ-04 AK5: with distances beyond the ends should stay on the way', () => {
  const course = courseOf(corner);

  expect([course.at(-10), course.at(1_000)]).toEqual([
    { x: 0, y: 0 },
    { x: 100, y: 50 },
  ]);
});

it('OBJ-04 AK5: with any part of any way should have the length asked for', async () => {
  const place = fc.record({
    x: fc.integer({ min: -500, max: 500 }),
    y: fc.integer({ min: 60, max: 500 }),
  });
  await fc.assert(
    fc.property(
      place,
      fc.constantFrom('straight', 'curved', 'elbow'),
      fc.integer({ min: 0, max: 100 }),
      fc.integer({ min: 0, max: 100 }),
      (end, route, one, other) => {
        const ends = { startSide: 'bottom', endSide: 'top' } as const;
        const way = routeConnector({ start: { x: 0, y: 0 }, end, ...ends, obstacles: [], route });
        const course = courseOf(way);
        const [from, to] = [one, other]
          .sort((a, b) => a - b)
          .map((share) => (share / 100) * course.length);
        const part = courseOf(course.between(from ?? 0, to ?? 0));
        // Curves are measured in steps, so their parts differ a little.
        expect(Math.abs(part.length - ((to ?? 0) - (from ?? 0)))).toBeLessThan(
          course.length * 0.002 + 1e-6,
        );
      },
    ),
    { seed, numRuns: 200 },
  );
});

it('with a way that is only a point should have no length and no parts', () => {
  const course = courseOf([
    ['M', 5, 5],
    ['L', 5, 5],
  ]);

  expect(course.length).toBe(0);
  expect(course.at(3)).toEqual({ x: 5, y: 5 });
  expect(course.between(0, 1)).toEqual([]);
});

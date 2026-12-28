import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { kinds } from './kinds/index.ts';
import { decodeStroke, encodeStroke, isStroke, type StrokePoint } from './strokes.ts';

const seed = 20_261_223;
const corner = { x: 0, y: 0 };

function furthestFrom(points: readonly StrokePoint[], others: readonly StrokePoint[]): number {
  return Math.max(
    ...points.map(({ x, y }) =>
      Math.min(...others.map((other) => Math.hypot(other.x - x, other.y - y))),
    ),
  );
}

it('OBJ-06: with any line should find every place again within a tenth of a unit', async () => {
  const place = fc.record({
    x: fc.integer({ min: 0, max: 50_000 }),
    y: fc.integer({ min: 0, max: 50_000 }),
    pressure: fc.integer({ min: 0, max: 100 }).map((percent) => percent / 100),
  });
  await fc.assert(
    fc.property(fc.array(place, { minLength: 1, maxLength: 30 }), (points) => {
      const decoded = decodeStroke(encodeStroke(points, corner));

      expect(furthestFrom(points, decoded)).toBeLessThan(0.1);
    }),
    { seed },
  );
});

it('OBJ-06: with a very long straight line should add places in between', () => {
  const decoded = decodeStroke(
    encodeStroke(
      [0, 9_000].map((x) => ({ x, y: 0, pressure: 0.5 })),
      corner,
    ),
  );

  expect(decoded.map(({ x }) => x)).toEqual([0, 3_000, 6_000, 9_000]);
});

it('OBJ-06: with 200 places should need about a kilobyte', () => {
  const points = Array.from({ length: 200 }, (_, index) => ({ x: index * 3, y: 0, pressure: 0.5 }));

  expect(encodeStroke(points, corner).length).toBeLessThan(1_400);
});

it.each([
  ['a dot', 'AAAAAAAAAACA', true],
  ['half a place', 'AAAAAAAAAACAAAA=', false],
  ['nothing', '', false],
  ['something else than Base64', '!', false],
  [
    'a line that does not touch its corner',
    encodeStroke([{ x: 8, y: 0, pressure: 1 }], corner),
    false,
  ],
])('with %s should answer whether it is a line: %s, %s', (_, points, expected) => {
  expect(isStroke(points)).toBe(expected);
});

it('ZFL-06: with a line should know its size without its width', () => {
  const points = encodeStroke(
    [
      { x: 0, y: 40, pressure: 1 },
      { x: 30, y: 0, pressure: 1 },
    ],
    corner,
  );
  const props = { x: 0, y: 0, order: 'V00000', ...kinds.stroke.defaults(), points };

  expect(kinds.stroke.size(props)).toEqual({ width: 30, height: 40 });
});

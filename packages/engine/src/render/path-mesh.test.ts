import type { Point } from '@zukumi/model';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PathCommand } from '../kinds/draw-item.ts';
import { ellipsePath } from '../kinds/paths.ts';
import { pathMesh, type MeshOptions, type MeshPiece } from './path-mesh.ts';
import { range } from '../range.ts';

const seed = 20_261_223;

function polygon(...points: (readonly [number, number])[]): PathCommand[] {
  return [...points.map(([x, y], index) => [index === 0 ? 'M' : 'L', x, y] as const), ['Z']];
}

function around(radii: readonly number[]): PathCommand[] {
  return polygon(
    ...radii.map((radius, index) => {
      const angle = (2 * Math.PI * index) / radii.length;
      return [100 + radius * Math.sin(angle), 100 - radius * Math.cos(angle)] as const;
    }),
  );
}

const square = polygon([0, 0], [100, 0], [100, 100], [0, 100]);
const star = around([100, 38, 100, 38, 100, 38, 100, 38, 100, 38]);
const bubble: PathCommand[] = [
  ['M', 20, 0],
  ['L', 160, 0],
  ['C', 171, 0, 180, 9, 180, 20],
  ['L', 180, 76],
  ['C', 180, 87, 171, 96, 160, 96],
  ['L', 72, 96],
  ['L', 36, 120],
  ['L', 36, 96],
  ['L', 20, 96],
  ['C', 9, 96, 0, 87, 0, 76],
  ['L', 0, 20],
  ['C', 0, 9, 9, 0, 20, 0],
  ['Z'],
];
/** Any area whose outline goes round its middle once. */
const anyArea = fc
  .array(fc.integer({ min: 60, max: 100 }), { minLength: 4, maxLength: 9 })
  .map(around);

function options(values: Partial<MeshOptions> = {}): MeshOptions {
  return { isFilled: true, stroke: { width: 4, style: 'solid' }, tolerance: 0.1, ...values };
}

interface Shade {
  readonly line: number;
  readonly fill: number;
}

/** What the graphics card does with a piece at one place, at one device pixel per unit. */
function shade(
  { form, numbers, width, pattern, period, phase }: MeshPiece,
  place: Point,
): Shade | null {
  const [ax, ay, bx, by, cx, cy, dx, dy] = numbers;
  const [a, b, c, d] = [
    { x: ax, y: ay },
    { x: bx, y: by },
    { x: cx, y: cy },
    { x: dx, y: dy },
  ];
  if (form === 'triangle') return isInTriangle(place, a, b, c) ? { line: 0, fill: 1 } : null;

  const length = Math.hypot(bx - ax, by - ay);
  const along = { x: (bx - ax) / length, y: (by - ay) / length };
  const left = { x: along.y, y: -along.x };
  const reach = reachOf(width);
  const outwards = (at: Point, inner: Point): Point => {
    const share = reach / ((at.x - inner.x) * left.x + (at.y - inner.y) * left.y);
    return { x: at.x + (at.x - inner.x) * share, y: at.y + (at.y - inner.y) * share };
  };
  const beside = (at: Point, out: Point, side: number, end: number): Point =>
    out.x === 0 && out.y === 0
      ? {
          x: at.x + (left.x * side + along.x * end) * reach,
          y: at.y + (left.y * side + along.y * end) * reach,
        }
      : { x: at.x + out.x * side * reach, y: at.y + out.y * side * reach };
  const [first, second, third, fourth] =
    form === 'rim'
      ? [outwards(a, c), c, outwards(b, d), d]
      : [beside(a, c, 1, -1), beside(a, c, -1, -1), beside(b, d, 1, 1), beside(b, d, -1, 1)];
  if (!isInTriangle(place, first, second, third) && !isInTriangle(place, second, third, fourth))
    return null;

  const way = (place.x - ax) * along.x + (place.y - ay) * along.y;
  const across = (place.x - ax) * left.x + (place.y - ay) * left.y;
  const onEdge = Math.min(length, Math.max(0, way));
  const distance = Math.hypot(way - onEdge, across);
  const dash = Math.abs(((phase + (period === 0 ? 0 : onEdge / period)) % 1) - 0.5) * period;
  const solid = coverage(distance - Math.max(width, 1) / 2) * Math.min(width, 1);
  const dotted = coverage(Math.hypot(dash, distance) - Math.max(width, 1) / 2);
  return {
    line: pattern === 2 ? dotted : Math.min(solid, coverage(outsideDash(pattern, dash, period))),
    fill: form === 'rim' ? coverage(Math.sign(across) * distance) : 0,
  };
}

/** How far a place lies outside of the dashes, given the distance to the middle of the next one. */
function outsideDash(pattern: number, dash: number, period: number): number {
  if (pattern === 0) return -1;
  if (pattern === 1) return dash - 0.3 * period;
  return Math.min(dash - 0.28 * period, 0.445 * period - dash);
}

/** Up to where a line of this width can leave a trace. */
function reachOf(width: number): number {
  return Math.max(width, width === 0 ? 0 : 1) / 2 + 1;
}

function coverage(distance: number): number {
  return Math.min(1, Math.max(0, 0.5 - distance));
}

function isInTriangle(point: Point, ...corners: [Point, Point, Point]): boolean {
  const sides = corners.map((a, index) => {
    const b = corners[(index + 1) % 3] ?? a;
    return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
  });
  return sides.every((side) => side > 0) || sides.every((side) => side < 0);
}

function shadesAt(pieces: readonly MeshPiece[], place: Point): Shade[] {
  return pieces.flatMap((piece) => shade(piece, place) ?? []);
}

/** Distance to a path of straight lines, negative inside. */
function distanceTo(path: readonly PathCommand[], place: Point): number {
  const points = path.flatMap((command) =>
    command[0] === 'M' || command[0] === 'L' ? [{ x: command[1], y: command[2] }] : [],
  );
  let [nearest, isInside] = [Infinity, false];
  for (const [index, a] of points.entries()) {
    const b = points[(index + 1) % points.length] ?? a;
    const [x, y] = [b.x - a.x, b.y - a.y];
    const share = ((place.x - a.x) * x + (place.y - a.y) * y) / (x ** 2 + y ** 2);
    const at = Math.min(1, Math.max(0, share));
    nearest = Math.min(nearest, Math.hypot(a.x + x * at - place.x, a.y + y * at - place.y));
    const crosses = a.y > place.y !== b.y > place.y;
    if (crosses && place.x < a.x + ((place.y - a.y) / y) * x) isInside = !isInside;
  }
  return isInside ? -nearest : nearest;
}

/** Off the usual grid, so that no place lies exactly between two pieces. */
const anyPlace = fc
  .tuple(fc.integer({ min: -200, max: 2_200 }), fc.integer({ min: -200, max: 2_200 }))
  .map(([x, y]) => ({ x: x / 10 + 0.0137, y: y / 10 + 0.0271 }));

it('OBJ-03: with any area should draw every place exactly once', async () => {
  await fc.assert(
    fc.property(anyArea, anyPlace, (path, place) => {
      const shades = shadesAt(pathMesh(path, options()), place);
      const distance = distanceTo(path, place);
      fc.pre(distance < 2 || distance > 6);
      expect(shades).toHaveLength(distance < 2 ? 1 : 0);
    }),
    { seed, numRuns: 500 },
  );
});

it('OBJ-03: with any area should give line and fill their exact width', async () => {
  await fc.assert(
    fc.property(anyArea, anyPlace, fc.integer({ min: 0, max: 8 }), (path, place, width) => {
      const stroke = { width, style: 'solid' } as const;
      const shades = shadesAt(pathMesh(path, options({ stroke })), place);
      const distance = distanceTo(path, place);
      const expected = {
        line: coverage(Math.abs(distance) - Math.max(width, 1) / 2) * Math.min(width, 1),
        fill: coverage(distance),
      };
      const shown = shades[0] ?? { line: 0, fill: 0 };
      expect(shown.line).toBeCloseTo(expected.line, 5);
      expect(shown.fill).toBeCloseTo(expected.fill, 5);
    }),
    { seed, numRuns: 500 },
  );
});

it.each([
  ['star', star, 11_166],
  ['speech bubble', bubble, 17_369],
  ['ellipse', ellipsePath({ x: 0, y: 0, width: 180, height: 120 }), 16_965],
])('OBJ-03: with a %s should leave no hole and no overlap', (...[, path, area]) => {
  const pieces = pathMesh(path, options());
  const places = range(10_000).map((index) => ({
    x: (index % 100) * 2 + 0.0137,
    y: Math.floor(index / 100) * 2 + 0.0271,
  }));

  const shades = places.map((place) => shadesAt(pieces, place));

  const filled = shades.flat().reduce((sum, { fill }) => sum + fill * 4, 0);
  expect(Math.max(...shades.map(({ length }) => length))).toBe(1);
  expect(filled / area).toBeCloseTo(1, 1);
});

it('OBJ-03: with a notch almost through the area should keep the pieces apart', () => {
  const notch = polygon([0, 0], [90, 0], [100, 90], [110, 0], [200, 0], [200, 100], [0, 100]);
  const places = range(2_000).map((index) => ({
    x: 80 + (index % 80) / 2 + 0.0137,
    y: 88 + Math.floor(index / 80) / 2 + 0.0271,
  }));

  const pieces = pathMesh(notch, options({ stroke: { width: 1, style: 'solid' } }));

  const counts = places.map((place) => shadesAt(pieces, place).length);
  expect(Math.max(...counts)).toBe(1);
});

it('OBJ-03: with points in the other direction should draw the same area', () => {
  const reversed = polygon([0, 100], [100, 100], [100, 0], [0, 0]);

  const place = { x: 0.7, y: 50.3 };

  expect(shadesAt(pathMesh(reversed, options()), place)).toEqual(
    shadesAt(pathMesh(square, options()), place),
  );
});

it('OBJ-03: with a line wider than the narrowest part should still show all of it', () => {
  const narrow = polygon([0, 0], [100, 0], [100, 10], [0, 10]);
  const wide = { width: 12, style: 'solid' } as const;

  const shades = shadesAt(pathMesh(narrow, options({ stroke: wide })), { x: 50.3, y: 5.1 });

  expect(Math.max(...shades.map(({ line }) => line))).toBe(1);
});

it('OBJ-03: with an inner line should draw it above the area', () => {
  const process: PathCommand[] = [...square, ['M', 10, 0], ['L', 10, 100]];

  const pieces = pathMesh(process, options());

  expect(pieces.at(-1)).toMatchObject({ form: 'line', numbers: [10, 0, 10, 100, 0, 0, 0, 0] });
});

it('OBJ-03: without fill should leave the inside empty', () => {
  const pieces = pathMesh(square, options({ isFilled: false }));

  expect(shadesAt(pieces, { x: 50.3, y: 40.1 })).toEqual([]);
});

it('OBJ-03: without fill and line should need no pieces', () => {
  expect(pathMesh(square, options({ isFilled: false, stroke: null }))).toEqual([]);
});

describe('dashes', () => {
  it.each(['dashed', 'dash_dotted', 'dotted'] as const)(
    'OBJ-03 AK1: with a %s line should fit whole periods around an area',
    (style) => {
      const pieces = pathMesh(square, options({ stroke: { width: 3, style } }));
      const rim = pieces.filter(({ form }) => form === 'rim');

      const periods = 400 / (rim[0]?.period ?? 0);

      expect(periods).toBeCloseTo(Math.round(periods));
      expect(new Set(rim.map(({ period }) => period)).size).toBe(1);
    },
  );

  it('OBJ-03 AK1: with a dashed line should continue the dash behind a corner', () => {
    const [first, second] = pathMesh(
      square,
      options({ isFilled: false, stroke: { width: 2, style: 'dashed' } }),
    );

    const { period = 1, phase = 0 } = first ?? {};

    expect(second?.phase).toBeCloseTo((phase + 100 / period) % 1);
  });

  it('OBJ-04 AK5: with an open line should begin and end with a dash', () => {
    const line: PathCommand[] = [
      ['M', 0, 0],
      ['L', 100, 0],
    ];

    const pieces = pathMesh(line, options({ stroke: { width: 2, style: 'dashed' } }));

    const shown = [0.1, 50.1, 99.9].map((x) => shadesAt(pieces, { x, y: 0.1 })[0]?.line);
    expect([shown[0], shown[2]]).toEqual([1, 1]);
  });

  it('OBJ-04 AK5: with dashes and dots should draw them in turn', () => {
    const line: PathCommand[] = [
      ['M', 0, 0],
      ['L', 72, 0],
    ];

    const pieces = pathMesh(line, options({ stroke: { width: 4, style: 'dash_dotted' } }));

    const shown = [0, 14, 18, 22, 36].map((x) => shadesAt(pieces, { x: x + 0.01, y: 0.01 })[0]);
    expect(shown.map((place) => place?.line)).toEqual([1, 0, 1, 0, 1]);
  });

  it('OBJ-04 AK5: with a dotted line should leave room between the dots', () => {
    const line: PathCommand[] = [
      ['M', 0, 0],
      ['L', 100, 0],
    ];

    const pieces = pathMesh(line, options({ stroke: { width: 4, style: 'dotted' } }));

    const shown = [0, 5, 10].map((x) => shadesAt(pieces, { x: x + 0.01, y: 0.01 })[0]?.line);
    expect(shown).toEqual([1, 0, 1]);
  });
});

const corner: PathCommand[] = [
  ['M', 0, 0],
  ['L', 90, 0],
  ['C', 95.5, 0, 100, 4.5, 100, 10],
  ['L', 100, 100],
];

it('OBJ-04 AK1: with a round corner should keep its width all along', () => {
  const pieces = pathMesh(corner, options({ stroke: { width: 6, style: 'solid' } }));
  // Rays from the middle of the corner across the line.
  const widths = range(30).map((step) => {
    const angle = ((step + 0.37) / 30) * (Math.PI / 2);
    const ray = range(200).map((index) => {
      const radius = 4 + index * 0.06;
      const place = { x: 90 + radius * Math.sin(angle), y: 10 - radius * Math.cos(angle) };
      return shadesAt(pieces, place).reduce((sum, { line }) => sum + line, 0) * 0.06;
    });
    return ray.reduce((sum, share) => sum + share, 0);
  });

  expect(Math.min(...widths)).toBeGreaterThan(5.8);
  expect(Math.max(...widths)).toBeLessThan(6.2);
});

it('OBJ-04 AK1: with a curve with one control point should run through its middle', () => {
  const pieces = pathMesh(
    [
      ['M', 0, 0],
      ['Q', 50, 100, 100, 0],
    ],
    options(),
  );

  // Halfway a curve lies halfway between its control point and the line between its ends.
  const [onCurve, atControl] = [50, 100].map((y) => shadesAt(pieces, { x: 50.1, y: y + 0.1 }));
  expect(onCurve?.map(({ line }) => line)).toEqual([1]);
  expect(atControl).toEqual([]);
});

it('OBJ-04 AK5: with an open end should be round', () => {
  const pieces = pathMesh(corner, options({ stroke: { width: 10, style: 'solid' } }));

  const [before, diagonal] = [
    { x: -4.1, y: 0.1 },
    { x: -4.1, y: 4.1 },
  ].map((place) => shadesAt(pieces, place)[0]?.line);

  expect([before, diagonal]).toEqual([1, 0]);
});

it('with a line back to where it came from should end round instead of far away', () => {
  const back: PathCommand[] = [
    ['M', 0, 0],
    ['L', 100, 0],
    ['L', 0, 0],
  ];

  const pieces = pathMesh(back, options());

  expect(pieces.map(({ numbers }) => numbers.slice(4))).toEqual([
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
});

it('with a finer tolerance should cut curves into more pieces', () => {
  const counts = [1, 0.1, 0.01].map((tolerance) => pathMesh(corner, options({ tolerance })).length);

  expect(counts).toEqual(counts.toSorted((a, b) => a - b));
  expect(new Set(counts).size).toBe(3);
});

it('with a path that is only a point should need no pieces', () => {
  expect(
    pathMesh(
      [
        ['M', 5, 5],
        ['L', 5, 5],
      ],
      options(),
    ),
  ).toEqual([]);
});

it('with a path without a beginning should throw', () => {
  expect(() => pathMesh([['L', 5, 5]], options())).toThrow('begins');
});

it('with an outline of very many corners should still cut it into pieces', () => {
  const corners = range(1_000);
  const comb = polygon(
    ...corners.map((index) => [index, index % 2 === 0 ? 0 : 1] as const),
    [999, 9],
    [0, 9],
  );

  expect(pathMesh(comb, options({ isFilled: true, stroke: null })).length).toBeGreaterThan(1_000);
});

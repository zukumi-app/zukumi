import '../test-support.ts';
import {
  rectBetween,
  sides,
  type PathCommand,
  type Point,
  type Rect,
  type Side,
} from '@zukumi/model';
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { contains, grow, intersects } from '../geometry.ts';
import { distanceToRoute, gripsOnLine, routeConnector, touches } from './route.ts';
import type { RouteInput } from './route-input.ts';
import { range } from '../range.ts';

vi.setConfig({ testTimeout: 60_000 });

const seed = 20_261_223;
/** A round corner passes the point of the sharp one at this distance. */
const CORNER_CUT = 4.2;

function input(values: Partial<RouteInput> = {}): RouteInput {
  return {
    start: { x: 0, y: 0 },
    startSide: 'right',
    end: { x: 300, y: 200 },
    endSide: 'left',
    obstacles: [],
    route: 'elbow',
    ...values,
  };
}

/** Points where the commands end. */
function stops(path: readonly PathCommand[]): Point[] {
  return path.flatMap(([, ...numbers]) => {
    const [x, y] = numbers.slice(-2);
    return x === undefined || y === undefined ? [] : [{ x, y }];
  });
}

/** Boxes around the single pieces. Straight pieces fill them, round corners stay inside. */
function pieces(path: readonly PathCommand[]): Rect[] {
  const points = stops(path);
  return points.slice(1).map((point, index) => rectBetween(points[index] ?? point, point));
}

function crossed(path: readonly PathCommand[], obstacles: readonly Rect[]): Rect[] {
  return obstacles.filter((rect) => pieces(path).some((piece) => intersects(piece, rect)));
}

function middleOf(rect: Rect, side: Side): Point {
  const [x, y] = [rect.x + rect.width / 2, rect.y + rect.height / 2];
  return {
    top: { x, y: rect.y },
    right: { x: rect.x + rect.width, y },
    bottom: { x, y: rect.y + rect.height },
    left: { x: rect.x, y },
  }[side];
}

/** Objects of different sizes in five rows and columns, at least ten units apart. */
const objects = fc
  .array(
    fc.record({
      width: fc.integer({ min: 90, max: 150 }),
      height: fc.integer({ min: 78, max: 130 }),
      shiftX: fc.nat(1_000),
      shiftY: fc.nat(1_000),
    }),
    { minLength: 25, maxLength: 25 },
  )
  .map((sizes) =>
    sizes.map(({ width, height, shiftX, shiftY }, index) => ({
      x: (index % 5) * 160 + 5 + (shiftX % (151 - width)),
      y: Math.floor(index / 5) * 140 + 5 + (shiftY % (131 - height)),
      width,
      height,
    })),
  );

/** A connector between the first and the last object, everything else is in the way. */
const crowdedBoard = fc
  .record({ objects, startSide: fc.constantFrom(...sides), endSide: fc.constantFrom(...sides) })
  .map(({ objects: rects, startSide, endSide }) => {
    const [first, last] = [rects[0], rects[24]];
    if (first === undefined || last === undefined) throw new Error('There are 25 objects');
    const obstacles = rects.slice(1, 24);
    const ends = { start: middleOf(first, startSide), end: middleOf(last, endSide) };
    return { targets: [first, last], input: input({ ...ends, startSide, endSide, obstacles }) };
  });

describe('straight and curved', () => {
  it('OBJ-04 AK1: with a straight route should connect both ends directly', () => {
    expect(routeConnector(input({ route: 'straight' }))).toEqual([
      ['M', 0, 0],
      ['L', 300, 200],
    ]);
  });

  it('OBJ-04 AK1: with a curved route should leave both objects at a right angle', () => {
    const path = routeConnector(input({ route: 'curved', end: { x: 300, y: 400 } }));

    expect(path).toEqual([
      ['M', 0, 0],
      ['C', 250, 0, 50, 400, 300, 400],
    ]);
  });

  it('OBJ-04 AK1: with free ends and a curved route should leave towards the other end', () => {
    const free = { startSide: null, endSide: null };

    const path = routeConnector(input({ ...free, route: 'curved', end: { x: 0, y: -200 } }));

    expect(path[1]).toEqual(['C', 0, -100, 0, -100, 0, -200]);
  });
});

it('OBJ-04 AK1: with ends at the same height should be a straight line', () => {
  const path = routeConnector(input({ end: { x: 300, y: 0 } }));

  expect(path).toEqual([
    ['M', 0, 0],
    ['L', 300, 0],
  ]);
});

it('OBJ-04 AK1: with ends at different heights should bend halfway, with round corners', () => {
  expect(stops(routeConnector(input()))).toEqual([
    { x: 0, y: 0 },
    { x: 140, y: 0 },
    { x: 150, y: 10 },
    { x: 150, y: 190 },
    { x: 160, y: 200 },
    { x: 300, y: 200 },
  ]);
});

it('OBJ-04 AK1: with the ends swapped should bend at the same place', () => {
  const swapped = { start: { x: 300, y: 200 }, startSide: 'left', end: { x: 0, y: 0 } } as const;

  const path = routeConnector(input({ ...swapped, endSide: 'right' }));

  expect(stops(path)).toEqual(stops(routeConnector(input())).reverse());
});

it('OBJ-04 AK1: with sides facing away from each other should still use these sides', () => {
  const path = routeConnector(
    input({ startSide: 'left', end: { x: 300, y: 0 }, endSide: 'right' }),
  );

  const xs = stops(path).map(({ x }) => x);
  expect([Math.min(...xs), Math.max(...xs)]).toEqual([-18, 318]);
});

it('OBJ-04 AK1: with an object in between should keep a distance of 18', () => {
  const obstacle = { x: 120, y: -50, width: 60, height: 80 };

  const path = routeConnector(input({ end: { x: 300, y: 0 }, obstacles: [obstacle] }));

  const lowerCorners = [
    { x: 120, y: 30 },
    { x: 180, y: 30 },
  ];
  expect(crossed(path, [obstacle])).toEqual([]);
  expect(lowerCorners.map((corner) => distanceToRoute(path, corner))).toEqual([18, 18]);
});

it('OBJ-04 AK1: with an object just beside the direct way should make room for it', () => {
  const beside = { x: 100, y: -105, width: 100, height: 100 };

  const path = routeConnector(input({ end: { x: 300, y: 0 }, obstacles: [beside] }));

  expect(Math.max(...stops(path).map(({ y }) => y))).toBe(13);
});

it('OBJ-04 AK1: with a narrow gap between objects should run through its middle', () => {
  const above = { x: 100, y: -200, width: 100, height: 190 };
  const below = { x: 100, y: 10, width: 100, height: 190 };

  const path = routeConnector(input({ end: { x: 300, y: 0 }, obstacles: [above, below] }));

  expect(path).toHaveLength(2);
});

it('OBJ-04 AK1: with touching objects should not run along their seam', () => {
  const above = { x: 100, y: -200, width: 100, height: 200 };
  const below = { x: 100, y: 0, width: 100, height: 200 };

  const path = routeConnector(input({ end: { x: 300, y: 0 }, obstacles: [above, below] }));

  expect(Math.max(...stops(path).map(({ y }) => Math.abs(y)))).toBeGreaterThan(200);
});

it('OBJ-04 AK1: with any crowded board should cross no obstacle', async () => {
  await fc.assert(
    fc.property(crowdedBoard, ({ input: crowded }) => {
      expect(crossed(routeConnector(crowded), crowded.obstacles)).toEqual([]);
    }),
    { seed, numRuns: 200 },
  );
});

it('OBJ-04 AK1: with the connected objects among the obstacles should go around them', async () => {
  await fc.assert(
    fc.property(crowdedBoard, ({ targets, input: crowded }) => {
      const obstacles = [...crowded.obstacles.slice(0, 22), ...targets];
      const path = routeConnector({ ...crowded, obstacles });
      expect(crossed(path, obstacles)).toEqual([]);
    }),
    { seed, numRuns: 200 },
  );
});

it('OBJ-04 AK3: with the objects at both ends on a crowded board should cross nothing and end where it should', async () => {
  await fc.assert(
    fc.property(crowdedBoard, ({ targets: [startRect, endRect], input: crowded }) => {
      const path = routeConnector({
        ...crowded,
        startRect: startRect ?? null,
        endRect: endRect ?? null,
      });
      const points = stops(path);
      const lines = pieces(path).filter((...[, index]) => path[index + 1]?.[0] === 'L');
      expect(crossed(path, crowded.obstacles)).toEqual([]);
      expect([points[0], points.at(-1)]).toEqual([crowded.start, crowded.end]);
      expect(lines.every(({ width, height }) => width < 1e-9 || height < 1e-9)).toBe(true);
    }),
    { seed, numRuns: 400 },
  );
});

it('OBJ-04 AK1: with any crowded board should connect both ends with level pieces only', async () => {
  await fc.assert(
    fc.property(crowdedBoard, ({ input: crowded }) => {
      const path = routeConnector(crowded);
      const points = stops(path);
      const lines = pieces(path).filter((...[, index]) => path[index + 1]?.[0] === 'L');
      expect([points[0], points.at(-1)]).toEqual([crowded.start, crowded.end]);
      expect(lines.every(({ width, height }) => width === 0 || height === 0)).toBe(true);
    }),
    { seed },
  );
});

it('OBJ-04 AK3: with the same objects in another order should give the same way', async () => {
  await fc.assert(
    fc.property(crowdedBoard, ({ input: crowded }) => {
      const reversed = { ...crowded, obstacles: crowded.obstacles.toReversed() };
      expect(routeConnector(reversed)).toEqual(routeConnector(crowded));
    }),
    { seed },
  );
});

it('OBJ-04 AK1: with more objects than it considers should avoid those on the way', () => {
  const aside = range(40).map((index) => ({
    x: index * 7,
    y: -80,
    width: 5,
    height: 5,
  }));
  const between = { x: 120, y: -30, width: 60, height: 60 };

  const path = routeConnector(input({ end: { x: 300, y: 0 }, obstacles: [...aside, between] }));

  expect(crossed(path, [between])).toEqual([]);
});

it('with a free end should arrive from any direction with the fewest bends', () => {
  const path = routeConnector(input({ endSide: null }));

  expect(path.filter(([type]) => type === 'C')).toHaveLength(1);
});

it('with an enclosed end should still connect both ends', () => {
  const walls = [
    { x: 200, y: 100, width: 200, height: 20 },
    { x: 200, y: 280, width: 200, height: 20 },
    { x: 200, y: 100, width: 20, height: 200 },
    { x: 380, y: 100, width: 20, height: 200 },
  ];

  const points = stops(routeConnector(input({ obstacles: walls })));

  expect([points[0], points.at(-1)]).toEqual([
    { x: 0, y: 0 },
    { x: 300, y: 200 },
  ]);
});

it('with an object that covers one end should take the way as if it were not there', () => {
  const cover = { x: 270, y: 150, width: 60, height: 100 };

  const path = routeConnector(input({ obstacles: [cover] }));

  expect(path).toEqual(routeConnector(input()));
});

it('with an object that covers one end should still avoid the others', () => {
  const cover = { x: 270, y: 150, width: 60, height: 100 };
  const between = { x: 120, y: 60, width: 60, height: 80 };

  const path = routeConnector(input({ obstacles: [cover, between] }));

  expect(crossed(path, [cover, between])).toEqual([cover]);
});

it('with both ends at the same point should not fail', () => {
  const free = { startSide: null, endSide: null };

  const path = routeConnector(input({ ...free, end: { x: 0, y: 0 } }));

  expect(stops(path)).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);
});

it('OBJ-04 AK1: with a bend should move the middle piece and keep both ends', () => {
  expect(stops(routeConnector(input({ bend: 40 })))).toEqual([
    { x: 0, y: 0 },
    { x: 180, y: 0 },
    { x: 190, y: 10 },
    { x: 190, y: 190 },
    { x: 200, y: 200 },
    { x: 300, y: 200 },
  ]);
});

it('OBJ-04 AK1: with a connector that is one straight piece should leave both objects as before', () => {
  const level = input({ end: { x: 300, y: 0 }, bend: 50 });

  const path = routeConnector(level);

  // Both ends keep their direction for a short way, and the piece between them moves down.
  expect(stops(path).slice(0, 2)).toEqual([
    { x: 0, y: 0 },
    { x: 9, y: 0 },
  ]);
  expect(gripsOnLine(level).points[0]).toEqual({ x: 150, y: 50 });
  expect(distanceToRoute(path, { x: 150, y: 50 })).toBe(0);
});

it('OBJ-04 AK1: with a straight route should ignore the bend', () => {
  const straight = input({ route: 'straight' });

  expect(routeConnector({ ...straight, bend: 80 })).toEqual(routeConnector(straight));
  expect(gripsOnLine({ ...straight, bend: 80 })).toEqual(gripsOnLine(straight));
});

it('OBJ-04 AK1: with a curve should move its middle exactly by the bend', () => {
  const curved = input({ route: 'curved', end: { x: 300, y: 0 } });

  expect(gripsOnLine(curved)).toEqual({ points: [], gaps: [{ x: 150, y: 0 }] });
  expect(gripsOnLine({ ...curved, bend: 60 }).points).toEqual([{ x: 150, y: 60 }]);
});

it('OBJ-04 AK1: with any bend should offer places that lie on the line', async () => {
  const route = fc.constantFrom<RouteInput['route'][]>('curved', 'elbow');
  const bends = fc.integer({ min: -900, max: 900 });
  await fc.assert(
    fc.property(crowdedBoard, route, bends, ({ input: crowded }, chosen, bend) => {
      const result = { ...crowded, route: chosen, bend };
      const way = routeConnector(result);
      const { points, gaps } = gripsOnLine(result);

      expect(gaps).toHaveLength(points.length + 1);
      for (const place of points) expect(distanceToRoute(way, place)).toBeLessThan(0.25);
      expect([stops(way).at(0), stops(way).at(-1)]).toEqual([crowded.start, crowded.end]);
    }),
    { seed, numRuns: 300 },
  );
});

it('OBJ-04 AK10: with any points should lead through all of them in their order', async () => {
  const route = fc.constantFrom<RouteInput['route'][]>('straight', 'curved', 'elbow');
  const coordinate = fc.integer({ min: -900, max: 900 });
  const places = fc.array(fc.record({ x: coordinate, y: coordinate }), {
    minLength: 1,
    maxLength: 10,
  });
  await fc.assert(
    fc.property(crowdedBoard, route, places, ({ input: crowded }, chosen, points) => {
      const result = { ...crowded, route: chosen, points };
      const way = routeConnector(result);

      for (const place of points) expect(distanceToRoute(way, place)).toBeLessThan(0.01);
      expect([stops(way).at(0), stops(way).at(-1)]).toEqual([crowded.start, crowded.end]);
      expect(gripsOnLine(result).gaps).toHaveLength(points.length + 1);
      for (const gap of gripsOnLine(result).gaps) {
        expect(distanceToRoute(way, gap)).toBeLessThan(CORNER_CUT);
      }
    }),
    { seed, numRuns: 300 },
  );
});

it('OBJ-04 AK10: with a point beside a line with right angles should turn as rarely as possible', () => {
  const way = routeConnector(input({ points: [{ x: 90, y: 100 }] }));

  // To the right, down through the point, and to the right again.
  expect(way.filter(([command]) => command === 'C')).toHaveLength(2);
  expect(gripsOnLine(input({ points: [{ x: 90, y: 100 }] })).points).toEqual([{ x: 90, y: 100 }]);
});

describe('selecting with a rectangle', () => {
  const corner = routeConnector(input({ route: 'elbow' }));

  it('ZFL-04 AK1: with a rectangle beside the bends should not touch the line', () => {
    const { x, y, width, height } = rectBetween({ x: 10, y: 60 }, { x: 100, y: 190 });

    expect(touches(corner, { x, y, width, height })).toBe(false);
  });

  it('ZFL-04 AK1: with a rectangle over a part of the line should touch it', () => {
    expect(touches(corner, { x: 140, y: 90, width: 20, height: 5 })).toBe(true);
  });

  it('ZFL-04 AK1: with the whole line within the rectangle should touch it', () => {
    expect(touches(corner, { x: -10, y: -10, width: 400, height: 400 })).toBe(true);
  });

  it('ZFL-04 AK1: with any rectangle should touch the line exactly if a place of it lies within', async () => {
    const coordinate = fc.integer({ min: -400, max: 400 });
    const size = fc.integer({ min: 1, max: 300 });
    const place = fc.record({ x: coordinate, y: coordinate });
    const area = fc.record({ x: coordinate, y: coordinate, width: size, height: size });
    await fc.assert(
      fc.property(place, place, area, (start, end, rect) => {
        const path = routeConnector(input({ start, end, route: 'straight' }));
        const places = range(2_001).map((index) => ({
          x: start.x + ((end.x - start.x) * index) / 2_000,
          y: start.y + ((end.y - start.y) * index) / 2_000,
        }));
        // Between two places lies less than a pixel, so a corner that is only grazed may be missed.
        const isWithin = places.some((point) => contains(rect, point));
        const isNear = places.some((point) => contains(grow(rect, 1), point));

        expect(touches(path, rect) || !isWithin).toBe(true);
        expect(!touches(path, rect) || isNear).toBe(true);
      }),
      { seed, numRuns: 500 },
    );
  });
});

it('OBJ-04: with ends that miss one level by a rounding error should run straight', () => {
  const path = routeConnector(
    input({ start: { x: 0, y: -88.00000000000001 }, end: { x: 60, y: -88.00000000000003 } }),
  );

  expect(path).toEqual([
    ['M', 0, -88.00000000000001],
    ['L', 60, -88.00000000000001],
  ]);
});

it('OBJ-04: with an end between two saved places should still begin and end exactly there', () => {
  const [start, end] = [
    { x: 0.0004, y: 0.0004 },
    { x: 300.0004, y: 200.0004 },
  ];

  const path = routeConnector(input({ start, end }));

  expect([stops(path).at(0), stops(path).at(-1)]).toEqual([start, end]);
});

describe('places on the way', () => {
  it('OBJ-04: with a point beside the line should return the distance', () => {
    const path = routeConnector(input({ end: { x: 300, y: 0 } }));

    expect(distanceToRoute(path, { x: 100, y: -7 })).toBe(7);
  });

  it('OBJ-04: with a point behind the end should return the distance to the end', () => {
    const path = routeConnector(input({ end: { x: 300, y: 0 } }));

    expect(distanceToRoute(path, { x: 303, y: 4 })).toBe(5);
  });

  it('OBJ-04: with a point in the bow of a curve should measure to the curve', () => {
    const path = routeConnector(
      input({ route: 'curved', end: { x: 0, y: 200 }, endSide: 'right' }),
    );

    // The curve reaches three quarters of the way to its control points.
    expect(distanceToRoute(path, { x: 75, y: 100 })).toBeLessThan(0.1);
  });
});

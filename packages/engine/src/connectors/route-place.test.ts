import '../test-support.ts';
import { sides, type PathCommand, type Point } from '@zukumi/model';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { range } from '../range.ts';
import { routeConnector } from './route.ts';

const seed = 20_261_223;

/** Points where the commands end. */
function stops(path: readonly PathCommand[]): Point[] {
  return path.flatMap(([, ...numbers]) => {
    const [x, y] = numbers.slice(-2);
    return x === undefined || y === undefined ? [] : [{ x, y }];
  });
}

/** Everything on a grid, as people align it. Many ways have the same length there. */
const alignedBoard = fc
  .record({
    start: alignedPoint(),
    end: alignedPoint(),
    startSide: fc.constantFrom(...sides, null),
    endSide: fc.constantFrom(...sides, null),
    obstacles: fc.array(
      fc
        .record({ at: alignedPoint(), columns: fc.integer({ min: 1, max: 12 }) })
        .map(({ at, columns }) => ({ ...at, width: columns * 20, height: 260 - columns * 20 })),
      { maxLength: 6 },
    ),
  })
  .map((board) => ({ ...board, route: 'elbow' as const }));

function alignedPoint(): fc.Arbitrary<Point> {
  const coordinate = fc.integer({ min: -25, max: 25 }).map((step) => step * 20);
  return fc.record({ x: coordinate, y: coordinate });
}

/** As many small moves leave it, with a rounding error in every place. */
function dragged<P extends Point>(place: P): P {
  const add = (value: number, by: number): number => range(25).reduce((sum) => sum + by, value);
  return { ...place, x: add(place.x, 33.333), y: add(place.y, 7.777) };
}

it('OBJ-04 AK3: with everything dragged many times should lead the same way', async () => {
  await fc.assert(
    fc.property(alignedBoard, (board) => {
      const { start, end, obstacles } = board;
      const path = routeConnector({
        ...board,
        ...{ start: dragged(start), end: dragged(end), obstacles: obstacles.map(dragged) },
      });

      const expected = stops(routeConnector(board)).map(dragged);
      expect(path).toHaveLength(expected.length);
      const farthest = stops(path).map(({ x, y }, index) =>
        Math.hypot(x - (expected[index]?.x ?? Infinity), y - (expected[index]?.y ?? Infinity)),
      );
      expect(Math.max(...farthest)).toBeLessThan(0.001);
    }),
    { seed, numRuns: 2_000 },
  );
});

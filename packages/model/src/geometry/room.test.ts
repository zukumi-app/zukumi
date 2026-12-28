import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import type { Rect } from '../base.ts';
import { limits } from '../limits.ts';
import { freePlaceIn, isFree, placeGap } from './room.ts';

const size = { width: 200, height: 200 };
const step = (size.width + placeGap) / 2;
const area = { x: -4_000, y: -4_000, width: 8_200, height: 8_200 };
const farthest = 4_000;

/** The same question asked in the simplest way: every place of every ring against everything. */
function nearestDistance(wanted: { x: number; y: number }, taken: readonly Rect[]): number | null {
  const steps = Array.from({ length: 61 }, (_, index) => index - 30);
  const free = steps
    .flatMap((column) => steps.map((row) => ({ column, row })))
    .filter(({ column, row }) => {
      const place = { x: wanted.x + column * step, y: wanted.y + row * step };
      const isInside = [place.x, place.y].every((at) => at >= area.x && at <= farthest);
      return isInside && isFree({ ...place, ...size }, taken);
    });
  const rings = free.map(({ column, row }) => Math.max(Math.abs(column), Math.abs(row)));
  return rings.length === 0 ? null : Math.min(...rings);
}

const anyLength = fc.integer({ min: 1, max: 3_000 });
const anyAt = fc.integer({ min: -4_500, max: 4_500 });
const anyRect = fc.record({ x: anyAt, y: anyAt, width: anyLength, height: anyLength });
const anyWanted = fc.record({
  x: fc.integer({ min: area.x, max: farthest }),
  y: fc.integer({ min: area.y, max: farthest }),
});

it('with any objects should find a free place in the nearest ring that has one', async () => {
  await fc.assert(
    fc.property(anyWanted, fc.array(anyRect, { maxLength: 60 }), (wanted, taken) => {
      const place = freePlaceIn(area, wanted, size, taken);

      const ring =
        place === null
          ? null
          : Math.round(Math.max(Math.abs(place.x - wanted.x), Math.abs(place.y - wanted.y)) / step);
      expect(ring).toBe(nearestDistance(wanted, taken));
      expect(place === null || isFree({ ...place, ...size }, taken)).toBe(true);
    }),
    { seed: 20_261_228, numRuns: 300 },
  );
});

it('with as many objects as a board can have and no room should look at each only a few times', () => {
  let looks = 0;
  const counted = (rect: Rect): Rect => ({
    ...rect,
    get x() {
      looks += 1;
      return rect.x;
    },
  });
  // Too flat to cover anything, except for the last one, which covers everything.
  const flat = Array.from({ length: limits.objectsPerBoard - 1 }, (_, index) =>
    counted({ x: -4_000, y: index % 4_000, width: 8_000, height: 0.1 }),
  );
  const taken = [...flat, counted({ ...area })];

  expect(freePlaceIn(area, { x: 0, y: 0 }, size, taken)).toBeNull();
  expect(looks).toBeLessThanOrEqual(60 * taken.length);
});

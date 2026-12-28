import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { intersects } from '../geometry.ts';
import { Shelves } from './shelves.ts';
import type { Rect } from '@zukumi/model';

const SIDE = 256;

const meetsAny = (rect: Rect, others: readonly Rect[]): boolean =>
  others.some((other) => intersects(rect, other));

describe('packing', () => {
  it('with any sizes should never let two rectangles overlap or leave the page', async () => {
    const size = fc.record({
      width: fc.integer({ min: 1, max: 120 }),
      height: fc.integer({ min: 1, max: 120 }),
    });

    await fc.assert(
      fc.property(fc.array(size, { maxLength: 60 }), (sizes) => {
        const shelves = new Shelves(SIDE);
        const placed = sizes.flatMap(({ width, height }) => {
          const spot = shelves.put(width, height);
          return spot === null ? [] : [{ ...spot, width, height }];
        });
        const overlaps = placed.filter((spot, index) => meetsAny(spot, placed.slice(index + 1)));
        const outside = placed.filter(
          ({ x, y, width, height }) => x + width > SIDE || y + height > SIDE,
        );
        expect({ overlaps, outside }).toEqual({ overlaps: [], outside: [] });
      }),
    );
  });

  it('with a full page should refuse, and take rectangles again once it is empty', () => {
    const shelves = new Shelves(SIDE);
    shelves.put(SIDE, SIDE);

    const refused = shelves.put(1, 1);
    shelves.clear();

    expect([refused, shelves.put(1, 1)]).toEqual([null, { x: 0, y: 0 }]);
  });
});

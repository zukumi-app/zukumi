import type { Rect } from '@zukumi/model';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { moved } from '../geometry.ts';
import { snap, snapEdges, snapPixels } from './snap.ts';

const seed = 20_261_223;
const reach = snapPixels.soft;

function rect(x: number, y: number, width = 100, height = 100): Rect {
  return { x, y, width, height };
}

const tenths = (min: number, max: number): fc.Arbitrary<number> =>
  fc.integer({ min: min * 10, max: max * 10 }).map((value) => value / 10);
const rects = fc.record({
  x: tenths(-500, 500),
  y: tenths(-500, 500),
  width: tenths(1, 300),
  height: tenths(1, 300),
});

describe('edges and middles', () => {
  it('ZFL-07 AK1: with nearly equal left edges should line them up', () => {
    const { by } = snap(rect(3, 300, 80, 80), [rect(0, 0)], reach);

    expect(by).toEqual({ x: -3, y: 0 });
  });

  it('ZFL-07 AK1: with nearly touching edges should close the gap', () => {
    const { by } = snap(rect(104, 37, 80, 30), [rect(0, 0)], reach);

    expect(by.x).toBe(-4);
  });

  it('ZFL-07 AK1: with nearly equal middles should line them up', () => {
    const { by } = snap(rect(32, 300, 40, 40), [rect(0, 0)], reach);

    expect(by.x).toBe(-2);
  });

  it('ZFL-07 AK1: with several places in reach should take the nearest', () => {
    const { by } = snap(rect(4, 300), [rect(0, 0), rect(6, 500)], reach);

    expect(by.x).toBe(2);
  });

  it('ZFL-07 AK1: with everything out of reach should stay in place', () => {
    const { by, guides } = snap(rect(6, 306, 50, 50), [rect(0, 0)], reach);

    expect(by).toEqual({ x: 0, y: 0 });
    expect(guides).toEqual([]);
  });

  it('ZFL-07 AK1: with strong snapping should reach further', () => {
    const { by } = snap(rect(11, 300), [rect(0, 0)], snapPixels.strong);

    expect(by.x).toBe(-11);
  });

  it('ZFL-07 AK1: with both axes in reach should snap to different neighbours', () => {
    const { by } = snap(rect(202, 303), [rect(200, 0), rect(0, 300)], reach);

    expect(by).toEqual({ x: -2, y: -3 });
  });

  it('ZFL-07 AK3: with equal edges should show one line across all of them', () => {
    const { guides } = snap(rect(2, 300, 80, 80), [rect(0, 0, 60), rect(0, 500, 150)], reach);

    expect(guides).toEqual([{ type: 'line', axis: 'x', at: 0, from: 0, to: 600 }]);
  });

  it('ZFL-07 AK3: with equal size and place should show both edges and the middle', () => {
    const { guides } = snap(rect(0, 300), [rect(0, 0)], reach);

    expect(guides.map(({ at }) => at)).toEqual([0, 100, 50]);
  });

  it('with no neighbours should stay in place', () => {
    expect(snap(rect(0, 0), [], reach)).toEqual({ by: { x: 0, y: 0 }, guides: [] });
  });
});

describe('equal distances', () => {
  // Different heights and tops keep the other axis out of play.
  const first = rect(0, 0, 100, 200);
  const second = rect(130, 20, 100, 150);

  it('ZFL-07 AK1: with a place behind two neighbours should keep their distance', () => {
    const { by } = snap(rect(263, 47, 70, 61), [first, second], reach);

    expect(by.x).toBe(-3);
  });

  it('ZFL-07 AK1: with a place before two neighbours should keep their distance', () => {
    const { by } = snap(rect(-102, 47, 70, 61), [first, second], reach);

    expect(by.x).toBe(2);
  });

  it('ZFL-07 AK1: with a place between two neighbours should move to the middle', () => {
    const { by } = snap(rect(117, 47, 70, 61), [first, rect(200, 20, 90, 150)], reach);

    expect(by.x).toBe(-2);
  });

  it('ZFL-07 AK1: with a distance too narrow for the rectangle should not move into it', () => {
    const { by } = snap(rect(82, 47, 70, 61), [first, second], reach);

    expect(by.x).toBe(0);
  });

  it('ZFL-07 AK1: with neighbours above each other should work the same way', () => {
    const upper = rect(0, 0, 200, 100);
    const lower = rect(20, 130, 150, 100);

    const { by } = snap(rect(47, 263, 61, 70), [upper, lower], reach);

    expect(by.y).toBe(-3);
  });

  it('ZFL-07 AK1: with neighbours in another row should ignore their distance', () => {
    const { by } = snap(rect(263, 447, 70, 61), [first, second], reach);

    expect(by.x).toBe(0);
  });

  it('ZFL-07 AK3: with equal distances should show and measure each of them', () => {
    const { guides } = snap(rect(263, 47, 70, 61), [first, second], reach);

    expect(guides).toEqual([
      { type: 'gap', axis: 'x', at: 95, from: 100, to: 130 },
      { type: 'gap', axis: 'x', at: 77.5, from: 230, to: 260 },
    ]);
  });

  it('ZFL-07 AK3: with a row of equal distances should show every distance once', () => {
    const row = [first, second, rect(360, 10, 100, 170)];

    const { guides } = snap(rect(262, 47, 70, 61), row, reach);

    expect(guides.map(({ from, to }) => [from, to])).toEqual([
      [100, 130],
      [230, 260],
      [330, 360],
    ]);
  });
});

describe('changing the size', () => {
  const free = { reach, keepsRatio: false };
  const fixed = { reach, keepsRatio: true };

  it('OBJ-14 AK9: with a dragged corner near two edges should line up both', () => {
    const neighbours = [rect(300, 0), rect(0, 400)];

    const { by } = snapEdges(rect(0, 0, 297, 396), { x: 1, y: 1 }, neighbours, free);

    expect(by).toEqual({ x: 3, y: 4 });
  });

  it('OBJ-14 AK9: with a dragged left edge should leave the right one alone', () => {
    // The right edge lies closer to the neighbour than the left one.
    const { by, guides } = snapEdges(
      rect(52, 200, 147, 50),
      { x: -1, y: 0 },
      [rect(50, 0, 150, 100)],
      free,
    );

    expect(by).toEqual({ x: -2, y: 0 });
    expect(guides).toEqual([{ type: 'line', axis: 'x', at: 50, from: 0, to: 250 }]);
  });

  it('OBJ-14 AK9: with a middle in reach should ignore it', () => {
    const { by } = snapEdges(rect(0, 200, 148, 50), { x: 1, y: 0 }, [rect(100, 0)], free);

    expect(by).toEqual({ x: 0, y: 0 });
  });

  it('OBJ-14 AK9: with a fixed ratio should follow the nearer axis along the diagonal', () => {
    const neighbours = [rect(196, 500), rect(500, 104)];

    const { by, guides } = snapEdges(rect(0, 0, 200, 100), { x: 1, y: 1 }, neighbours, fixed);

    expect(by).toEqual({ x: -4, y: -2 });
    expect(guides.map(({ axis }) => axis)).toEqual(['x']);
  });

  it('OBJ-14 AK9: with a fixed ratio and only one axis in reach should use that one', () => {
    const { by } = snapEdges(
      rect(0, 0, 200, 100),
      { x: 1, y: -1 },
      [rect(500, -3, 100, 40)],
      fixed,
    );

    expect(by).toEqual({ x: 6, y: -3 });
  });

  it('OBJ-14 AK9: with everything out of reach should change nothing', () => {
    const result = snapEdges(rect(0, 0), { x: 1, y: 1 }, [rect(300, 300)], fixed);

    expect(result).toEqual({ by: { x: 0, y: 0 }, guides: [] });
  });
});

describe('any board', () => {
  it('ZFL-07 AK1: with any neighbours should move at most as far as the reach', async () => {
    await fc.assert(
      fc.property(rects, fc.array(rects, { maxLength: 30 }), (moving, neighbours) => {
        const { by } = snap(moving, neighbours, reach);
        expect(Math.max(Math.abs(by.x), Math.abs(by.y))).toBeLessThanOrEqual(reach);
      }),
      { seed, numRuns: 500 },
    );
  });

  it('ZFL-07 AK3: with any movement should show a guide on the same axis', async () => {
    await fc.assert(
      fc.property(rects, fc.array(rects, { maxLength: 30 }), (moving, neighbours) => {
        const { by, guides } = snap(moving, neighbours, reach);
        const axes = new Set(guides.map(({ axis }) => axis));
        expect(by.x === 0 || axes.has('x')).toBe(true);
        expect(by.y === 0 || axes.has('y')).toBe(true);
      }),
      { seed, numRuns: 500 },
    );
  });

  it('ZFL-07 AK1: with a rectangle that has snapped should not move again', async () => {
    await fc.assert(
      fc.property(rects, rects, (moving, neighbour) => {
        const placed = moved(moving, snap(moving, [neighbour], reach).by);
        const { by } = snap(placed, [neighbour], reach);
        expect(Math.max(Math.abs(by.x), Math.abs(by.y))).toBeLessThan(1e-9);
      }),
      { seed, numRuns: 1_000 },
    );
  });
});

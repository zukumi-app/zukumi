import { describe, expect, it } from 'vitest';
import { boundsOf } from '../geometry.ts';
import { outlineOf } from './outline.ts';

describe('outline of a ribbon', () => {
  it('OBJ-06: with a straight line should reach half of its width beyond it on every side', () => {
    const line = Float32Array.from([0, 0, 4, 100, 0, 4]);

    const bounds = boundsOf(outlineOf(line));

    expect(bounds?.x).toBeCloseTo(-4, 5);
    expect(bounds?.y).toBeCloseTo(-4, 5);
    expect(bounds?.width).toBeCloseTo(108, 5);
    expect(bounds?.height).toBeCloseTo(8, 5);
  });

  it('OBJ-06 AK2: with changing width should be narrower where the pen was light', () => {
    const line = Float32Array.from([0, 0, 1, 50, 0, 1, 100, 0, 10]);

    const heights = outlineOf(line).flatMap(([, x = 0, y = 0]) => (x < 60 ? [Math.abs(y)] : []));

    expect(Math.max(...heights)).toBeCloseTo(1, 5);
  });

  it('OBJ-06: with a single dot should draw a circle', () => {
    const bounds = boundsOf(outlineOf(Float32Array.from([5, 5, 3])));

    expect(bounds?.width).toBeCloseTo(6, 1);
    expect(bounds?.height).toBeCloseTo(6, 1);
  });
});

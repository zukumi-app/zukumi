import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { gridOf } from './grid.ts';

const view = (scale: number, pixelRatio = 1, x = 0) => ({
  scale,
  pixelRatio,
  origin: { x, y: 0 },
  width: 800,
  height: 600,
});

it('with any zoom should keep the dots between half and all of their usual distance', async () => {
  const zoom = fc.double({ min: 0.02, max: 8, noNaN: true });
  const pixelRatio = fc.constantFrom(1, 1.25, 2, 3);

  await fc.assert(
    fc.property(zoom, pixelRatio, (at, ratio) => {
      const { spacing, finerDots } = gridOf(view(at * ratio, ratio));

      expect(spacing / ratio).toBeGreaterThanOrEqual(32 - 1e-9);
      expect(spacing / ratio).toBeLessThanOrEqual(64 + 1e-9);
      expect(finerDots).toBeGreaterThanOrEqual(-1e-9);
      expect(finerDots).toBeLessThanOrEqual(1);
    }),
  );
});

it('with the view far away should still give a place that a shader can count with', () => {
  const { offset, spacing } = gridOf(view(1, 1, 12_345_678));

  expect(Math.abs(offset.x)).toBeLessThan(2 * spacing);
  expect((12_345_678 - offset.x) % (2 * spacing)).toBe(0);
});

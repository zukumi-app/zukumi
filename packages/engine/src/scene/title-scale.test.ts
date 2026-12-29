import { expect, it } from 'vitest';
import { titleScaleAt } from './title-scale.ts';

const TITLE_SIZE = 16;

it.each([1, 0.75, 0.6, 0.4, 0.2, 0.1])(
  'ZFL-03 AK2: with a zoom of %d should show titles with at least 12 pixels',
  (zoom) => {
    const size = TITLE_SIZE * zoom * titleScaleAt(zoom);

    expect(size).toBeGreaterThanOrEqual(12 - 1e-9);
  },
);

it.each([1, 0.65, 0.4, 0.2])(
  'ZFL-03 AK2: with a zoom of %d should show titles with 16 pixels or a little more',
  (zoom) => {
    const size = TITLE_SIZE * zoom * titleScaleAt(zoom);

    expect(size).toBeGreaterThanOrEqual(TITLE_SIZE - 1e-9);
    expect(size).toBeLessThan(20);
  },
);

it('ZFL-03 AK2: with a zoom far out should not enlarge titles more than eight times', () => {
  expect(titleScaleAt(0.01)).toBe(8);
});

it('with a zoom that hardly changes should keep the size of titles', () => {
  expect(titleScaleAt(0.5)).toBe(titleScaleAt(0.51));
});

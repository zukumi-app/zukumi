import { expect, it } from 'vitest';
import { pictureSize, usefulScales } from './picture-size.ts';

const view = (width: number, height: number) => ({ x: 0, y: 0, width, height });

it('SVE-05 AK1: with a small part of the board should offer three sizes', () => {
  expect(usefulScales(view(1000, 500))).toEqual([1, 2, 3]);
  expect(pictureSize(view(1000, 500), 3)).toEqual({ width: 3000, height: 1500, scale: 3 });
});

it('SVE-05 AK1: with a part that is too large for the third size should end with what is possible', () => {
  const area = view(2000, 1600);

  const { width, height } = pictureSize(area, 3);

  expect(usefulScales(area)).toEqual([1, 2, 3]);
  expect(width * height).toBeLessThanOrEqual(16_000_000);
  expect(width).toBeGreaterThan(2 * area.width);
});

it('SVE-05 AK1: with a huge board should make the one possible picture smaller', () => {
  const area = view(40_000, 1000);

  expect(usefulScales(area)).toEqual([1]);
  expect(pictureSize(area, 1)).toEqual({ width: 16_000, height: 400, scale: 0.4 });
});

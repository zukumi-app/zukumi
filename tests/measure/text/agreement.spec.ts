import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { cases, japanese } from './cases.ts';
import { comparePixels, LARGEST_OFFSET, largestOffsetOf, openBench, show } from './compare.ts';

test.beforeEach(async ({ page }) => {
  await openBench(page);
});

for (const zoom of [0.3, 1, 2.5]) {
  for (const textCase of cases) {
    test(`OBJ-01 AK1: with "${textCase.name}" at zoom ${String(zoom)} should show the same lines at the same place`, async ({
      page,
    }, testInfo) => {
      const geometry = await show(page, textCase, zoom);
      const pixels = await comparePixels(page);
      const largestOffset = await largestOffsetOf(page, textCase, geometry.fontSize, zoom);

      testInfo.annotations.push({
        type: 'measured',
        description: JSON.stringify({ ...geometry, ...pixels, case: textCase.name, zoom }),
      });
      expect(geometry.fieldLines).toEqual(geometry.engineLines);
      if (textCase.lines !== undefined) expect(geometry.fieldLines).toEqual(textCase.lines);
      expect(geometry.farthestEdge).toBeLessThanOrEqual(LARGEST_OFFSET);
      expect(pixels.farthestX).toBeLessThanOrEqual(largestOffset);
      expect(pixels.farthestY).toBeLessThanOrEqual(largestOffset);
    });
  }
}

test('with Japanese should show the same lines', async ({ page }) => {
  const { fieldLines, engineLines } = await show(page, japanese, 1);

  expect(fieldLines).toEqual(engineLines);
});

test('with a canvas moved on purpose should report that distance', async ({ page }) => {
  await show(page, { ...japanese, paragraphs: ['Kasse schließen'] }, 1);
  await page.evaluate(() => {
    window.bench.redrawShifted(0.8, -2);
  });

  const { farthestX, farthestY } = await comparePixels(page);

  expect(farthestX).toBeCloseTo(0.8, 0);
  expect(farthestY).toBeCloseTo(2, 0);
});

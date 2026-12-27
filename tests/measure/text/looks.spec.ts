import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { comparePixels, LARGEST_OFFSET, largestOffsetOf, openBench, show } from './compare.ts';
import { looks } from './looks.ts';

test.beforeEach(async ({ page }) => {
  await openBench(page);
});

for (const zoom of [0.3, 1, 2.5]) {
  for (const textCase of looks) {
    test(`OBJ-01 AK3: with "${textCase.name}" at zoom ${String(zoom)} should show the same lines at the same place`, async ({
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
      expect(geometry.farthestEdge).toBeLessThanOrEqual(LARGEST_OFFSET);
      expect(pixels.farthestX).toBeLessThanOrEqual(largestOffset);
      expect(pixels.farthestY).toBeLessThanOrEqual(largestOffset);
    });
  }
}

test('OBJ-01 AK3: with looks and lists should break lines as in every other browser', async ({
  page,
}) => {
  const lines: Record<string, string[]> = {};
  for (const textCase of looks) {
    lines[textCase.name] = (await show(page, textCase, 1)).engineLines;
  }

  // One file for all browsers and pixel ratios.
  expect(`${JSON.stringify(lines, null, 2)}\n`).toMatchSnapshot('generated.looks.json');
});

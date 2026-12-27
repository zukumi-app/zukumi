import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { comparePixels, LARGEST_OFFSET, largestOffsetOf, openBench, show } from './compare.ts';
import { generated } from './generated.ts';

const BATCH = 10;
/** Each batch takes twenty pictures, many of them of a large area. */
test.describe.configure({ timeout: 120_000 });

const batches = Array.from({ length: generated.length / BATCH }, (_, index) => index * BATCH);

test.beforeEach(async ({ page }) => {
  await openBench(page);
});

for (const zoom of [0.3, 1, 2.5]) {
  for (const first of batches) {
    test(`with generated texts from ${String(first)} at zoom ${String(zoom)} should show the same lines at the same place`, async ({
      page,
    }, testInfo) => {
      const measured = [];
      for (const textCase of generated.slice(first, first + BATCH)) {
        const geometry = await show(page, textCase, zoom);
        measured.push({
          case: textCase.name,
          zoom,
          ...geometry,
          ...(await comparePixels(page)),
          largestOffset: await largestOffsetOf(page, textCase, geometry.fontSize, zoom),
        });
      }

      testInfo.annotations.push({ type: 'measured', description: JSON.stringify(measured) });
      const deviations = measured.filter(
        ({ engineLines, fieldLines, farthestEdge, farthestX, farthestY, largestOffset }) =>
          engineLines.join('\n') !== fieldLines.join('\n') ||
          farthestEdge > LARGEST_OFFSET ||
          Math.max(farthestX, farthestY) > largestOffset,
      );
      expect(measured).toHaveLength(BATCH);
      expect(deviations).toEqual([]);
    });
  }
}

test('with generated texts should break lines as in every other browser', async ({ page }) => {
  const lines: Record<string, string[]> = {};
  for (const textCase of generated) {
    lines[textCase.name] = (await show(page, textCase, 1)).engineLines;
  }

  // One file for all browsers and pixel ratios.
  expect(`${JSON.stringify(lines, null, 2)}\n`).toMatchSnapshot('generated.lines.json');
});

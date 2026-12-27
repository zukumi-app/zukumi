import { expect } from '@playwright/test';
import { sampleObject } from '../../../packages/engine/dev/sample.ts';
import { test } from '../coverage.ts';

/** Several sheets, because every one bends in its own way. Their texts stay clear of the areas. */
const notes = [
  sampleObject(1, 'note', { x: 50, y: 50, order: 'V00000', color: 'straw' }, 'Holz'),
  sampleObject(2, 'note', { x: 400, y: 50, order: 'V00001', color: 'mint' }, 'Leim'),
  sampleObject(3, 'hidden_sheet', { x: 750, y: 50, order: 'V00002', color: 'sky' }, ''),
];
const areas = [50, 400].flatMap((left, index) => [
  {
    name: `the paper of note ${String(index + 1)}`,
    left: left + 4,
    top: 64,
    right: left + 196,
    bottom: 90,
  },
  { name: `the edge of note ${String(index + 1)}`, left, top: 236, right: left + 200, bottom: 280 },
]);
areas.push({ name: 'the back of a hidden note', left: 750, top: 50, right: 950, bottom: 280 });
/**
 * The export calculates the bent sheet again instead of using the shader. Measured were 2 steps of
 * 255 at most, and single pixels at the edge and at the dots of the grid.
 */
const LARGEST_MEAN = 3;
const LARGEST_CLEAR_SHARE = 0.04;

for (const theme of ['light', 'dark'] as const) {
  test(`NOT-14 AK5: with raised notes in ${theme} should export them as the board shows them`, async ({
    page,
  }, testInfo) => {
    await page.goto('/tests/measure/engine/page/');
    await page.waitForFunction(() => 'exportBench' in window);

    const exported = await page.evaluate(
      ([objects, chosen]) => window.exportBench.draw(objects, chosen),
      [notes, theme] as const,
    );

    const shown = (await page.screenshot({ scale: 'device' })).toString('base64');
    for (const { name, ...area } of areas) {
      const difference = await page.evaluate(
        ([first, second, place]) => window.exportBench.compare(first, second, place),
        [shown, exported, area] as const,
      );
      testInfo.annotations.push({ type: name, description: JSON.stringify(difference) });
      expect(difference.mean, name).toBeLessThanOrEqual(LARGEST_MEAN);
      expect(difference.clear, name).toBeLessThanOrEqual(LARGEST_CLEAR_SHARE);
    }
  });
}

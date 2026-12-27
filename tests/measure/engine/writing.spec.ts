import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { writtenObjects } from './page/objects.ts';

const LARGEST_OFFSET = 0.5;

for (const zoom of [0.6, 1, 2.35]) {
  for (const { name, object } of writtenObjects) {
    test(`OBJ-01 AK1: with ${name} at zoom ${String(zoom)} should not move any text when writing ends`, async ({
      page,
    }, testInfo) => {
      await page.goto('/tests/measure/engine/page/');
      await page.waitForFunction(() => 'writingBench' in window);
      const view = { center: { x: 160.3, y: 120.7 }, zoom };
      await page.evaluate(([shown, at]) => window.writingBench.write(shown, at), [
        object,
        view,
      ] as const);
      const written = (await page.screenshot({ scale: 'device' })).toString('base64');

      await page.evaluate(() => window.writingBench.stop());

      const drawn = (await page.screenshot({ scale: 'device' })).toString('base64');
      const distance = await page.evaluate(
        ([before, after]) => window.writingBench.compare(before, after),
        [written, drawn] as const,
      );
      testInfo.annotations.push({ type: 'distance', description: JSON.stringify(distance) });
      expect(await page.evaluate(() => window.writingBench.lines())).toBeGreaterThan(0);
      expect(distance.x).toBeLessThanOrEqual(LARGEST_OFFSET);
      expect(distance.y).toBeLessThanOrEqual(LARGEST_OFFSET);
    });
  }
}

import { expect, test } from '@playwright/test';
import { openBench } from './open-page.ts';

test('PER-10: with the shaders translated should hear no complaint', async ({ page }) => {
  await openBench(page);

  expect(await page.evaluate(() => window.surfaceBench.translateShaders())).toEqual([]);
});

test('PER-10: with the flags of the browser should use the same', async ({ page }) => {
  await openBench(page);

  const flags = await page.evaluate(() => window.surfaceBench.comparedFlags());

  expect(flags.filter(([, own, browser]) => own !== browser)).toEqual([]);
});

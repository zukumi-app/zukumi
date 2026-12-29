import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { openPlayground, quiet, state } from './playground.ts';

/** Without a screen Chromium reads every picture back. The engine itself never does. */
const FROM_THE_BROWSER = 'GPU stall due to ReadPixels';

/** Firefox tells in the console what makes drawing slow, the other browsers only what fails. */
test('ZFL-01: with a board drawn, moved and zoomed should cause no warning of the graphics interface', async ({
  page,
}) => {
  const warnings: string[] = [];
  page.on('console', (message) => {
    const text = message.text();
    if (/webgl/i.test(text) && !text.includes(FROM_THE_BROWSER)) warnings.push(text);
  });

  await openPlayground(page, 'count=30');
  await page.evaluate(() => {
    window.playground.engine.camera.jumpTo({ center: { x: 300, y: 200 }, zoom: 2 });
  });
  await quiet(page);

  expect(warnings).toEqual([]);
});

test('PER-10 AK4: with a browser that offers no graphics card should go on drawing with WebGL', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const gpu = { requestAdapter: () => Promise.resolve(null) };
    Object.defineProperty(navigator, 'gpu', { value: gpu });
  });
  await openPlayground(page, 'count=30');
  const before = await page.screenshot();

  await page.evaluate(() => {
    window.playground.engine.update({ prefersWebGpu: true });
  });
  await expect.poll(async () => (await state(page))?.webGpu).toBe('failed');
  await quiet(page);

  expect((await state(page))?.graphics).toBe('ok');
  expect((await page.screenshot()).equals(before)).toBe(true);
});

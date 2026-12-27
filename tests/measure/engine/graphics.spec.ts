import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { openPlayground, quiet } from './playground.ts';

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

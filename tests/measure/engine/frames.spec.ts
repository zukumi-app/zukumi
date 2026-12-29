import { expect, test } from '@playwright/test';
import { measure, turnWheel } from '../frames/acting.ts';
import { openPlayground } from './playground.ts';

test('Q-01: with the wheel moving the view should count the pictures', async ({ page }) => {
  await openPlayground(page);

  const { frames } = await measure(page, 'moving the view', () => turnWheel(page, 2, 1.5), 20);

  expect(frames).toBeGreaterThan(0);
});

test('Q-01: with a wheel the board does not hear should refuse to measure', async ({ page }) => {
  await openPlayground(page);
  await page.evaluate(() => {
    window.addEventListener(
      'wheel',
      (event) => {
        event.stopImmediatePropagation();
      },
      { capture: true },
    );
  });

  const measured = measure(page, 'moving the view', () => turnWheel(page, 2, 1.5), 20);

  await expect(measured).rejects.toThrow('Nothing was drawn while moving the view');
});

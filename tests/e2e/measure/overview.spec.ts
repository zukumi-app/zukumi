import { expect, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { board } from '../mock-api.ts';
import { chooseView } from '../support/many-boards.ts';

declare global {
  var delays: Map<number, number>;
}

const allowed = 200;
const rounds = 10;

/** Notes for every interaction how long it took until the next picture. */
async function recordDelays(page: Page): Promise<void> {
  await page.addInitScript(() => {
    globalThis.delays = new Map();
    const events: PerformanceObserverInit & { durationThreshold: number } = {
      type: 'event',
      durationThreshold: 16,
      buffered: true,
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!(entry instanceof PerformanceEventTiming)) continue;
        const { interactionId, duration } = entry;
        if (interactionId === 0) continue;
        delays.set(interactionId, Math.max(duration, delays.get(interactionId) ?? 0));
      }
    }).observe(events);
  });
}

/** The first page as a list, and five of them as tiles, which are the most work for the browser. */
for (const [view, shown] of [
  ['List', 100],
  ['Tiles', 500],
] as const) {
  test(`BRD-01 AK5: with ${String(shown)} of 1,500 boards in the view "${view}" should react to three of four actions within 200 ms`, async ({
    quietPage,
    api,
  }) => {
    api.boards(...Array.from({ length: 1_500 }, (_, index) => board(index)));
    await recordDelays(quietPage);
    await quietPage.goto('/', { waitUntil: 'networkidle' });
    // The one opened last stands above them.
    const all = quietPage.getByRole('region', { name: 'All boards' });
    await chooseView(quietPage, view);
    for (let loaded = 100; loaded < shown; loaded += 100) {
      await expect(all.locator('li')).toHaveCount(loaded - 1);
      await all.getByRole('button', { name: 'Show more boards' }).click();
    }
    await expect(all.locator('li')).toHaveCount(shown - 1);

    for (let round = 0; round < rounds; round += 1) {
      await quietPage.getByRole('button', { name: /settings/ }).click();
      await quietPage.keyboard.press('Escape');
      await quietPage
        .getByRole('button', { name: /^Share/ })
        .first()
        .click();
      // The dialog loads when it is wanted, and before that there is nothing to close.
      await expect(quietPage.getByRole('dialog')).toBeVisible();
      await quietPage.keyboard.press('Escape');
      await expect(quietPage.getByRole('dialog')).toHaveCount(0);
    }

    const measured = await quietPage.evaluate(() => [...delays.values()]);
    const sorted = measured.toSorted((a, b) => a - b);
    test.info().annotations.push({ type: 'delays in ms', description: sorted.join(', ') });
    // The browser leaves out what was faster than 16 ms, which only makes this stricter.
    expect(sorted.length).toBeGreaterThan(0);
    expect(sorted[Math.ceil(sorted.length * 0.75) - 1]).toBeLessThanOrEqual(allowed);
  });
}

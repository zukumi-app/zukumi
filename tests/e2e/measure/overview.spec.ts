import { expect, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { board } from '../mock-api.ts';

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
        const { interactionId, duration } = entry as PerformanceEventTiming;
        if (interactionId === 0) continue;
        delays.set(interactionId, Math.max(duration, delays.get(interactionId) ?? 0));
      }
    }).observe(events);
  });
}

test('BRD-01 AK5: with 200 boards should react to three of four actions within 200 ms', async ({
  quietPage,
  api,
}) => {
  const all = Array.from({ length: 200 }, (_, index) => board(index));
  api.on('GET /api/boards', ({ url }) => ({
    body: url.searchParams.has('cursor')
      ? { items: all.slice(100), next: null }
      : { items: all.slice(0, 100), next: 'second' },
  }));
  await recordDelays(quietPage);
  await quietPage.goto('/', { waitUntil: 'networkidle' });
  await expect(
    quietPage.getByRole('region', { name: 'All boards' }).getByRole('listitem'),
  ).toHaveCount(199);

  for (let round = 0; round < rounds; round += 1) {
    await quietPage.getByRole('button', { name: /settings/ }).click();
    await quietPage.keyboard.press('Escape');
    await quietPage
      .getByRole('button', { name: /^Share/ })
      .first()
      .click();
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

import { expect, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { board } from '../mock-api.ts';
import { chooseView } from '../support/many-boards.ts';

interface Reactions {
  /** From each click or key until the browser has painted what came of it, in ms. */
  readonly delays: number[];
  /** The longest time in which the page did nothing else, in ms. */
  longestBlock: number;
}

declare global {
  var reactions: Reactions;
}

const allowed = 200;
const storageKey = 'test-reactions';
/** How long each page of the list is on its way, so that people act while it still loads. */
const slowAnswerMs = 700;

/** Works in every browser. What a page has noted outlives it, because signing out may load another one. */
async function recordReactions(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    // Only this script writes it, so its form is known.
    const isKept = (value: unknown): value is Reactions =>
      typeof value === 'object' && value !== null && 'delays' in value;
    const kept: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    globalThis.reactions = isKept(kept) ? kept : { delays: [], longestBlock: 0 };
    globalThis.addEventListener('pagehide', () => {
      sessionStorage.setItem(key, JSON.stringify(reactions));
    });
    const note = ({ timeStamp }: Event): void => {
      requestAnimationFrame(() => {
        setTimeout(() => {
          reactions.delays.push(performance.now() - timeStamp);
        });
      });
    };
    for (const type of ['click', 'keydown']) {
      globalThis.addEventListener(type, note, { capture: true });
    }
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      reactions.longestBlock = Math.max(reactions.longestBlock, now - last);
      last = now;
    }, 10);
  }, storageKey);
}

/** Starting the app counts elsewhere. */
async function startOver(page: Page): Promise<void> {
  await page.evaluate(() => {
    globalThis.reactions.delays.length = 0;
    globalThis.reactions.longestBlock = 0;
  });
}

async function openAndCloseMenu(page: Page): Promise<void> {
  const opener = page.getByRole('button', { name: /settings/ });
  await opener.click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
}

for (const count of [1_000, 5_000]) {
  test(`BRD-01 AK5: with ${String(count)} boards should react to every action within 200 ms, also while the list loads, after signing in and with another person`, async ({
    quietPage,
    api,
  }, { annotations }) => {
    test.setTimeout(120_000);
    api.signedOut().boards(...Array.from({ length: count }, (_, index) => board(index)));
    await quietPage.route('**/api/boards?*', async (route) => {
      await new Promise((resolve) => {
        setTimeout(resolve, slowAnswerMs);
      });
      await route.fallback();
    });
    await recordReactions(quietPage);
    await quietPage.goto('/sign-in', { waitUntil: 'networkidle' });
    await startOver(quietPage);
    const all = quietPage.getByRole('region', { name: 'All boards' });

    await quietPage.getByRole('button', { name: /Mira Sandhoff/ }).click();
    await openAndCloseMenu(quietPage);
    // The one opened last stands above them.
    await expect(all.locator('li')).toHaveCount(99);
    await chooseView(quietPage, 'Tiles');
    await all.getByRole('button', { name: 'Show more boards' }).click();
    await openAndCloseMenu(quietPage);
    await expect(all.locator('li')).toHaveCount(199);
    await quietPage.getByRole('searchbox').pressSequentially('Board 99');
    await expect(all.getByRole('link', { name: 'Board 99', exact: true })).toBeVisible();
    await quietPage.getByRole('button', { name: /settings/ }).click();
    await quietPage.getByRole('button', { name: 'Sign out', exact: true }).click();
    await quietPage.getByRole('button', { name: /Jonas Perlich/ }).click();
    await openAndCloseMenu(quietPage);
    await expect(all.locator('li').first()).toBeVisible();

    const { delays, longestBlock } = await quietPage.evaluate(() => globalThis.reactions);
    const sorted = delays.map(Math.round).toSorted((a, b) => a - b);
    annotations.push(
      { type: 'delays in ms', description: sorted.join(', ') },
      { type: 'longest block in ms', description: String(Math.round(longestBlock)) },
    );
    expect(sorted.length).toBeGreaterThan(10);
    expect(sorted.at(-1)).toBeLessThanOrEqual(allowed);
    expect(longestBlock).toBeLessThanOrEqual(allowed);
  });
}

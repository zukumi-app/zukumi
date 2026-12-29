import { expect, type Page } from '@playwright/test';
import {
  objectOn,
  openBoardPage,
  showBoard,
  statusLine,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { showEverything } from '../support/narrow.ts';

/** Notes below each other. Five of them are taller than every window of these tests. */
async function writeColumn(page: Page, ...texts: string[]): Promise<void> {
  await expect(writingField(page)).toBeFocused();
  for (const text of texts) {
    await page.keyboard.type(text);
    await page.keyboard.press('ControlOrMeta+Enter');
  }
  await page.keyboard.type('Last');
  await page.keyboard.press('Escape');
  // What is typed early becomes notes a little later, and the view follows them.
  await expect(objectOn(page, /: Last/)).toBeVisible();
}

async function showEverythingByButton(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Show everything' }).click();
}

/** Names of the notes that a bar covers or that are not completely on the canvas. */
async function coveredNotes(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const canvas = document.querySelector('[data-area=canvas]');
    if (canvas === null) throw new Error('There is no canvas');
    const frame = canvas.getBoundingClientRect();
    const bars = [
      ...document.querySelectorAll('[data-area=strip], [data-area=toolbar], [data-area=zoom]'),
    ].map((bar) => bar.getBoundingClientRect());
    return [...canvas.querySelectorAll('[role=group]')].flatMap((note) => {
      const box = note.getBoundingClientRect();
      const isInside =
        box.left >= frame.left &&
        box.right <= frame.right &&
        box.top >= frame.top &&
        box.bottom <= frame.bottom;
      const isCovered = bars.some(
        (bar) =>
          box.left < bar.right &&
          box.right > bar.left &&
          box.top < bar.bottom &&
          box.bottom > bar.top,
      );
      return isInside && !isCovered ? [] : [note.getAttribute('aria-label') ?? ''];
    });
  });
}

if (needsServer) {
  for (const [device, viewport, showAll] of [
    ['a wide window', { width: 1280, height: 720 }, showEverythingByButton],
    ['a phone', { width: 390, height: 844 }, showEverything],
  ] as const) {
    test(`ZFL-02 AK1: with "Show everything" on ${device} should keep every note clear of the bars`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Everything'));
      await writeColumn(page, 'One', 'Two', 'Three', 'Four', 'Five');
      await page.setViewportSize(viewport);
      // Beside the notes, because the bar of the selected one keeps the wheel to itself.
      await page.mouse.move(20, 400);
      await page.mouse.wheel(0, 3000);
      await expect(page.getByRole('button', { name: 'Back to content' })).toBeVisible();

      await showAll(page);

      await expect(objectOn(page, /^Note, Straw/)).toHaveCount(6);
      await expect.poll(() => coveredNotes(page)).toEqual([]);
    });
  }

  for (const [way, before, after, showAll] of [
    [
      'a phone to a laptop',
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
      showEverything,
    ],
    [
      'a laptop to a phone',
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
      showEverythingByButton,
    ],
  ] as const) {
    test(`ZFL-02 AK4: with the next visit moving from ${way} should fit what was in view`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Two devices');
      const page = await openBoardPage(mira, board);
      await writeNotes(page, 'One', 'Two', 'Three', 'Four');
      await page.setViewportSize(before);
      await showAll(page);
      await page.waitForResponse(
        (response) => response.url().endsWith('/visit') && response.status() === 204,
      );
      // Two seconds after the last move, so the picture has followed it.
      const seen = await objectOn(page, /: One/).boundingBox();
      await page.close();
      const next = await mira.newPage();
      await next.setViewportSize(after);

      await showBoard(next, board);

      await expect(objectOn(next, /^Note, Straw/)).toHaveCount(4);
      await expect.poll(() => coveredNotes(next)).toEqual([]);
      const now = await objectOn(next, /: One/).boundingBox();
      const isLarger = (now?.width ?? 0) > (seen?.width ?? 0);
      expect(isLarger).toBe(after.width > before.width);
    });
  }

  test('ZFL-02 AK1: with a first visit should open with every note clear of the bars', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'First visit', aylin);
    const page = await openBoardPage(mira, board);
    await writeColumn(page, 'One', 'Two', 'Three', 'Four', 'Five');
    await expect(statusLine(page, 'Saved')).toBeVisible();

    const visitor = await openBoardPage(aylin, board);

    await expect(objectOn(visitor, /^Note, Straw/)).toHaveCount(6);
    await expect.poll(() => coveredNotes(visitor)).toEqual([]);
  });

  test('ZFL-02 AK1: with a timer that moves the view bar down should still keep every note clear', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Everything'));
    await writeColumn(page, 'One', 'Two', 'Three', 'Four', 'Five');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Workshop' }).click();
    await page.getByRole('button', { name: 'Start timer' }).click();
    await page.getByRole('button', { name: '5 minutes', exact: true }).click();
    await expect(page.locator('[data-area=strip]')).toBeVisible();

    await showEverything(page);

    await expect(objectOn(page, /^Note, Straw/)).toHaveCount(6);
    await expect.poll(() => coveredNotes(page)).toEqual([]);
  });

  for (const { side, x, y, angle } of [
    { side: 'above', x: 0, y: 3000, angle: -Math.PI / 2 },
    { side: 'below', x: 0, y: -3000, angle: Math.PI / 2 },
    { side: 'on the left', x: 3000, y: 0, angle: Math.PI },
  ]) {
    test(`ZFL-02 AK2: with all content ${side} should offer the way back in that direction`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Way back'));
      await writeColumn(page);
      await page.mouse.move(640, 300);

      await page.mouse.wheel(x, y);

      const button = page.getByRole('button', { name: 'Back to content' });
      await expect(button).toBeVisible();
      const shown = await button.locator('svg').evaluate((arrow) => arrow.style.rotate);
      // Compares directions, because half a turn has two signs.
      expect(Math.cos(Number.parseFloat(shown) - angle)).toBeGreaterThan(0.98);
    });
  }

  test('ZFL-02 AK2: with "Back to content" clicked should show the content and go away', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Way back'));
    await writeColumn(page);
    await page.mouse.move(640, 300);
    await page.mouse.wheel(3000, 0);

    await page.getByRole('button', { name: 'Back to content' }).click();

    await expect(objectOn(page, 'Note, Straw: Last')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Back to content' })).toHaveCount(0);
  });
}

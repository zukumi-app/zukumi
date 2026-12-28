import { expect, type Page } from '@playwright/test';
import { inBoardMenu, openBoardPage, showBoard, writeNotes } from '../board-page.ts';
import { moving } from '../moving.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

declare global {
  var looks: string[];
}

/** What opens above a board. */
const above: Readonly<Record<string, (page: Page) => Promise<void>>> = {
  'the menu of a note': async (page) => {
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menu')).toBeVisible();
  },
  'a menu within the menu of the board': async (page) => {
    await expect(await inBoardMenu(page, 'Details', { within: 'Board' })).toBeVisible();
  },
  'the list of shortcuts': async (page) => {
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Shortcuts' })).toBeVisible();
  },
};

if (needsServer) {
  for (const [name, open] of Object.entries(above)) {
    test(`BAR-07 AK2: with reduced motion and ${name} open should have nothing that glides or blinks`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Motion'));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await writeNotes(page, 'One');

      await open(page);

      expect(await moving(page)).toEqual([]);
    });
  }

  test('BAR-07 AK2: with reduced motion should show the pointer of someone else at its new place at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Motion', aylin);
    const other = await openBoardPage(aylin, board);
    await writeNotes(other, 'One');
    // A selected object carries the name as well.
    await other.keyboard.press('Escape');
    const page = await mira.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await showBoard(page, board);
    await other.mouse.move(300, 300);
    const pointer = page.locator('[data-area=canvas] [data-look]', { hasText: 'Aylin Torun' });
    await expect(pointer).toBeVisible();
    await pointer.evaluate((element: HTMLElement) => {
      globalThis.looks = [element.style.transform];
      new MutationObserver(() => {
        if (looks.at(-1) !== element.style.transform) looks.push(element.style.transform);
      }).observe(element, { attributeFilter: ['style'] });
    });

    await other.mouse.move(700, 500);

    await expect.poll(() => page.evaluate(() => looks.length)).toBeGreaterThan(1);
    // Whoever starts to glide is still on the way after the next pictures.
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(resolve);
          });
        }),
    );
    expect(await page.evaluate(() => looks)).toHaveLength(2);
  });

  test('PER-05 AK3: with "Full" chosen should let pointers glide although the system reduces motion', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Motion', aylin);
    const other = await openBoardPage(aylin, board);
    await writeNotes(other, 'One');
    // A selected object carries the name as well.
    await other.keyboard.press('Escape');
    const page = await mira.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ownPreferences(page, { motion: 'full' });
    await showBoard(page, board);
    await other.mouse.move(300, 300);
    const pointer = page.locator('[data-area=canvas] [data-look]', { hasText: 'Aylin Torun' });
    await expect(pointer).toBeVisible();
    await pointer.evaluate((element: HTMLElement) => {
      globalThis.looks = [element.style.transform];
      new MutationObserver(() => {
        if (looks.at(-1) !== element.style.transform) looks.push(element.style.transform);
      }).observe(element, { attributeFilter: ['style'] });
    });

    await other.mouse.move(700, 500);

    // At once would be one new place, on the way there are several.
    await expect.poll(() => page.evaluate(() => looks.length)).toBeGreaterThan(3);
  });
}

import { expect, type Page } from '@playwright/test';
import { objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';

const waitingMs = 1_500;

/** A board on which nothing loads ahead and every further part arrives late. */
async function openSlowly(page: Page): Promise<void> {
  await page.route('**/_nuxt/*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, waitingMs));
    await route.continue();
  });
}

const openers = [
  {
    part: 'the search',
    open: (page: Page) => page.keyboard.press('ControlOrMeta+f'),
    field: (page: Page) => page.getByRole('searchbox', { name: 'Search this board' }),
  },
  {
    part: 'the panel for more objects',
    open: (page: Page) => page.getByRole('button', { name: 'Insert more' }).click(),
    field: (page: Page) => page.getByRole('group', { name: 'Insert more' }).getByRole('searchbox'),
  },
  {
    part: 'a comment',
    open: (page: Page) => page.keyboard.press('c'),
    field: (page: Page) => page.getByRole('textbox', { name: 'Write a comment' }),
  },
] as const;

test.describe('parts that load later', () => {
  for (const { part, open, field } of openers) {
    test(`Q-08: with ${part} still loading should keep what is typed`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      // Without spare time nothing is there before somebody asks for it.
      await mira.addInitScript(() => {
        globalThis.requestIdleCallback = () => 0;
      });
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Slow parts'));
      await writeNotes(page, 'One');
      await openSlowly(page);

      await open(page);
      await page.keyboard.type('note');

      await expect(field(page)).toHaveValue('note');
      await expect(field(page)).toBeFocused();
      await expect(objectOn(page, /^Note/)).toHaveCount(1);
    });
  }

  test('Q-08: with a kanban board from the panel still loading should keep its name', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    await mira.addInitScript(() => {
      globalThis.requestIdleCallback = () => 0;
    });
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Slow kanban'));
    await writeNotes(page, 'One');
    await openSlowly(page);

    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.keyboard.type('kanban');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox', { name: /^Kanban board/ })).toBeFocused();
    await page.keyboard.type('Ideas');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, /Ideas/)).toHaveCount(1);
    await expect(objectOn(page, /^Note/)).toHaveCount(1);
  });

  test('Q-08: with escape while a part loads should close it as soon as it is there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    await mira.addInitScript(() => {
      globalThis.requestIdleCallback = () => 0;
    });
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Given up'));
    await writeNotes(page, 'One');
    await openSlowly(page);

    const loaded = page.waitForResponse('**/_nuxt/*.js');
    await page.keyboard.press('ControlOrMeta+f');
    await page.keyboard.press('Escape');
    await loaded;

    // The key goes to the board again, so the panel has come and gone.
    await expect(async () => {
      await page.keyboard.press('t');
      await expect(
        page.getByRole('button', { name: 'Text', exact: true, pressed: true }),
      ).toBeVisible({ timeout: 200 });
    }).toPass();
    await expect(page.getByRole('searchbox')).toHaveCount(0);
  });
});

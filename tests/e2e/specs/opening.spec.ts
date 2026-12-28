import { expect, type BrowserContext } from '@playwright/test';
import {
  findInOverview,
  objectOn,
  openBoardPage,
  statusLine,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';

/** Every file that contains the words is missing until the test brings it back. */
async function loseFile(context: BrowserContext, words: string): Promise<() => void> {
  let isLost = true;
  await context.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (isLost && body.includes(words)) await route.abort();
    else await route.fulfill({ response, body });
  });
  return () => {
    isLost = false;
  };
}

const inBoard = '#version 300 es';

test('BRD-03 AK1: with a note written should still have it after loading again', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'First of all'));
  await writeNotes(page, 'Hello');
  await expect(statusLine(page, 'Saved')).toBeVisible();

  await page.reload();

  await expect(objectOn(page, 'Note, Straw: Hello')).toBeVisible();
});

/** What a browser says about files that are missing on purpose. */
const missing: { readonly expected: [RegExp[], { scope: 'test' }] } = {
  expected: [
    [
      // What the framework writes to the console when a page cannot load.
      /NUXT_E1005/,
      // The page starts again by itself, and Firefox names the typeface whose loading that ends.
      /downloadable font: download failed.*status=2152398850/,
    ],
    { scope: 'test' },
  ],
};

test.describe('missing files', () => {
  test.use(missing);

  test('ZFL-15, Q-08: with the board impossible to load should say so and open it on trying again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Lost and found');
    const bringBack = await loseFile(mira, inBoard);
    const page = await mira.newPage();
    await page.goto(`/boards/${board}`);
    await expect(page.getByRole('heading', { name: 'Zukumi could not start' })).toBeVisible();
    // The page starts again once by itself, in case there is a newer version.
    await expect(() => expectAccessible(page)).toPass();

    bringBack();
    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(writingField(page)).toBeFocused();
  });

  test('ZFL-15, Q-08: with a board opened from the overview impossible to load should say so', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    await createBoard(mira, baseURL, 'Behind a link');
    const bringBack = await loseFile(mira, inBoard);
    const page = await mira.newPage();
    await page.goto('/');

    await findInOverview(page, 'Behind a link');
    await page.getByRole('link', { name: 'Behind a link' }).first().click();

    // The page starts again once by itself, in case there is a newer version.
    await page.waitForURL(/\/boards\//);
    const again = page.getByRole('button', { name: 'Try again' });
    await expect(again).toBeVisible();
    bringBack();
    await again.click();
    await expect(writingField(page)).toBeFocused();
  });
});

test.describe('missing files', () => {
  test.use(missing);

  test('ZFL-15, Q-08: with the word breaks impossible to load should keep the board and offer to try again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const bringBack = await loseFile(mira, 'createHyphenator');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'No word breaks'));
    await writeNotes(page, 'Hello');
    const notice = page.getByText('Part of this page could not be loaded.');
    await expect(notice).toBeVisible();
    await expect(statusLine(page, 'Saved')).toBeVisible();
    await expect(objectOn(page, 'Note, Straw: Hello')).toBeVisible();

    bringBack();
    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(notice).toHaveCount(0);
    await expect(objectOn(page, 'Note, Straw: Hello')).toBeVisible();
  });

  test('ZFL-15, Q-08: with a panel impossible to load should say so and open it on trying again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const bringBack = await loseFile(mira, 'boardSearch.with');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'No search'));
    await writeNotes(page, 'Hello');

    await page.keyboard.press('ControlOrMeta+f');

    await expect(page.getByText('Part of this page could not be loaded.')).toBeVisible();
    bringBack();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('searchbox', { name: 'Search this board' })).toBeVisible();
  });
});

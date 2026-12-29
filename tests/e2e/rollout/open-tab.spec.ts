import { expect, type Page, type Response } from '@playwright/test';
import {
  clickObject,
  objectOn,
  showBoard,
  statusLine,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { createBoard, openPage, test } from '../real-server.ts';
import { hasSettled, isOfNextVersion, rollOut } from './next-version.ts';

function isHashedFile(url: string): boolean {
  return /^\/_nuxt\/[^/]+$/.test(new URL(url).pathname);
}

/** Files the page has loaded so far. */
async function loadedFiles(page: Page): Promise<string[]> {
  const urls = await page.evaluate(() =>
    performance.getEntriesByType('resource').map(({ name }) => name),
  );
  return [...new Set(urls.filter(isHashedFile))];
}

test('ZUS-06 AK1: with a new version rolled out should let an open tab go on working', async ({
  signIn,
  baseURL,
}) => {
  const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
  const board = await createBoard(mira, baseURL, 'Rollout', aylin);
  const oldTab = await showBoard(await mira.newPage(), board);
  await writeNotes(oldTab, 'Before');
  await expect(statusLine(oldTab, 'Saved')).toBeVisible();
  const oldFiles = await loadedFiles(oldTab);

  rollOut();

  // Whatever the old servers have changed at the end is caught up on.
  expect(hasSettled()).toBe(true);

  const later: Response[] = [];
  oldTab.on('response', (response) => {
    if (isHashedFile(response.url())) later.push(response);
  });
  const newTab = await openPage(aylin, `/boards/${board}`);
  await expect(objectOn(newTab, 'Note, Straw: Before')).toBeVisible();
  // The new version really consists of other files, and the open tab still belongs to the old one.
  const newFiles = await loadedFiles(newTab);
  expect(newFiles.length).toBeGreaterThan(0);
  expect(newFiles.every(isOfNextVersion)).toBe(true);
  expect(oldFiles.length).toBeGreaterThan(0);
  expect(oldFiles.some(isOfNextVersion)).toBe(false);

  await expect(statusLine(oldTab, 'Saved')).toBeVisible({ timeout: 30_000 });
  await clickObject(oldTab, 'Note, Straw: Before');
  await expect(writingField(oldTab)).toBeFocused();
  await oldTab.keyboard.press('End');
  await oldTab.keyboard.type(' and after');
  await oldTab.keyboard.press('Escape');
  await expect(objectOn(newTab, 'Note, Straw: Before and after')).toBeVisible();

  // Past the cache, because another person's tab would have to load them, too.
  const states = await oldTab.evaluate(
    (urls) =>
      Promise.all(urls.map(async (url) => (await fetch(url, { cache: 'no-store' })).status)),
    oldFiles,
  );
  expect([...new Set(states)]).toEqual([200]);
  later.length = 0;
  // Only loads when somebody opens it.
  await oldTab.getByRole('button', { name: /people here, show all$/ }).click();
  await expect(oldTab.getByRole('complementary', { name: 'People' })).toBeVisible();
  await expect.poll(() => later.length).toBeGreaterThan(0);
  expect(later.map((response) => [response.status(), isOfNextVersion(response.url())])).toEqual(
    later.map(() => [200, false]),
  );
  await expect(oldTab.getByRole('alertdialog')).toHaveCount(0);
});

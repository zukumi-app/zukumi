import { expect } from '@playwright/test';
import { test } from '../fixtures.ts';
import { board } from '../mock-api.ts';
import { openMySpace, shortcutOf, changeShortcut } from '../support/my-space.ts';

test.use({ asksForCard: true });

test('PER-05 AK1: with free keys pressed should show them for the command', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);

  await changeShortcut(quietPage, 'Note', 'j');

  const note = shortcutOf(quietPage, 'Note');
  await expect(note.locator('kbd')).toHaveText('J');
  await expect(note.getByRole('button')).toBeFocused();
});

test('PER-05 AK1: with keys of another command should name it and hand them over on request', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);
  await changeShortcut(quietPage, 'Note', 't');
  await expect(quietPage.getByRole('alert')).toContainText('These keys belong to “Text”');

  await quietPage.getByRole('button', { name: 'Use them anyway' }).click();

  await expect(shortcutOf(quietPage, 'Note').locator('kbd')).toHaveText('T');
  await expect(shortcutOf(quietPage, 'Text')).toContainText('None');
});

test('PER-05 AK1: with keys of the browser should refuse them and stay open', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await openMySpace(quietPage);

  await changeShortcut(quietPage, 'Note', 'F5');

  await expect(quietPage.getByRole('alert')).toContainText('The browser uses these keys');
  await expect(quietPage.getByRole('button', { name: 'Press the new keys' })).toBeVisible();
});

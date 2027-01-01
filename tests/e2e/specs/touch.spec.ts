import { expect, type Page } from '@playwright/test';
import { tooSmall } from '../board-page.ts';
import { test } from '../fixtures.ts';
import { accessList, board, persons, type MockApi } from '../mock-api.ts';
import { openMySpace } from '../support/my-space.ts';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

async function openOverview(page: Page, api: MockApi): Promise<void> {
  api.boards(board(1, { name: 'Tool wall' }), board(2)).on('GET /api/boards/*/access', () => ({
    body: accessList({ person: persons.jonas, right: 'edit' }),
  }));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Share Tool wall' })).toBeVisible();
}

test('BAR-07 AK1: with a touch screen should offer large targets on the sign-in page', async ({
  quietPage,
  api,
}) => {
  api.signedOut();

  await quietPage.goto('/');

  await expect(quietPage.getByRole('button', { name: 'Mira Sandhoff' })).toBeVisible();
  expect(await tooSmall(quietPage, 44)).toEqual([]);
});

test('BAR-07 AK1: with a touch screen should offer large targets on the overview', async ({
  quietPage,
  api,
}) => {
  await openOverview(quietPage, api);

  expect(await tooSmall(quietPage, 44)).toEqual([]);
});

test('BAR-07 AK1: with a touch screen should offer large targets in the person menu', async ({
  quietPage,
  api,
}) => {
  await openOverview(quietPage, api);

  await quietPage.getByRole('button', { name: /settings/ }).click();

  await expect(quietPage.getByText('Switch person')).toBeVisible();
  expect(await tooSmall(quietPage, 44)).toEqual([]);
});

test('BAR-07 AK1: with a touch screen should offer large choices in a list', async ({
  quietPage,
  api,
}) => {
  await openOverview(quietPage, api);
  await quietPage.getByRole('button', { name: /settings/ }).click();

  await quietPage.getByRole('combobox', { name: 'Language' }).click();

  await expect(quietPage.getByRole('option', { name: 'Deutsch' })).toBeVisible();
  expect(await tooSmall(quietPage, 44)).toEqual([]);
});

test('BAR-07 AK1: with a touch screen should offer large targets while sharing', async ({
  quietPage,
  api,
}) => {
  await openOverview(quietPage, api);

  await quietPage.getByRole('button', { name: 'Share Tool wall' }).click();

  await expect(quietPage.getByRole('button', { name: 'Remove Jonas Perlich' })).toBeVisible();
  expect(await tooSmall(quietPage, 44)).toEqual([]);
});

test('BAR-07 AK1: with a touch screen should offer a large button on a notice', async ({
  quietPage,
  api,
}) => {
  await openOverview(quietPage, api);
  await quietPage.getByRole('button', { name: /settings/ }).click();

  await quietPage.getByRole('button', { name: 'Sign out everywhere' }).click();

  await expect(quietPage.getByText('You are signed out on all devices.')).toBeVisible();
  expect(await tooSmall(quietPage, 44)).toEqual([]);
});

test('PER-03: with a touch screen should tell to hold a tool to arrange the toolbar', async ({
  quietPage,
  api,
}) => {
  await openOverview(quietPage, api);
  await openMySpace(quietPage);

  await quietPage.getByRole('radio', { name: 'Advanced' }).click();

  await expect(quietPage.getByText(/right in the toolbar: touch and hold a tool/)).toBeVisible();
});

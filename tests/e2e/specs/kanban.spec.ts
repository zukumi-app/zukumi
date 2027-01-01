import { expect } from '@playwright/test';
import { objectOn, settledCenterOf } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { test } from '../real-server.ts';
import { bar, insert, open } from '../support/contents.ts';
import { boxOf } from '../support/layout.ts';

test('OBJ-10 AK1: with a kanban board should add a column behind another one', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Kanban');
  await insert(page, 'Kanban board');
  await expect(page.getByRole('textbox', { name: /^Kanban board/ })).toBeFocused();
  await page.keyboard.press('Escape');

  await bar(page).getByRole('button', { name: 'Columns' }).click();
  await page
    .getByRole('group', { name: 'To do' })
    .getByRole('button', { name: 'Insert a column on the right' })
    .click();

  await expect(page.getByRole('group', { name: 'Column 2' })).toBeVisible();
});

test('OBJ-10 AK3: with the plus beside a kanban board and between two columns should name the new ones at once', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'More columns');
  await insert(page, 'Kanban board');
  const field = page.getByRole('textbox', { name: /^Kanban board/ });
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await expect(field).toBeFocused();
  await page.keyboard.type('Later');
  await page.keyboard.press('Escape');
  const kanban = objectOn(page, /^Kanban board/);
  await settledCenterOf(kanban);
  const box = await kanban.boundingBox();
  // Four columns of 360 with gaps of 16 in between and around them.
  const scale = (box?.width ?? 0) / 1520;
  await page.mouse.move((box?.x ?? 0) + 384 * scale, (box?.y ?? 0) + 2, { steps: 3 });
  await page.getByRole('button', { name: 'Insert a column on the right', exact: true }).click();
  await expect(field).toBeFocused();
  await page.keyboard.type('Next');
  await page.keyboard.press('Escape');

  await bar(page).getByRole('button', { name: 'Columns' }).click();
  await expect(page.getByRole('listitem').getByRole('group')).toHaveCount(5);
  await expect(
    page.getByRole('listitem').nth(1).getByRole('group', { name: 'Next' }),
  ).toBeVisible();
  await expect(
    page.getByRole('listitem').nth(4).getByRole('group', { name: 'Later' }),
  ).toBeVisible();
  await expectAccessible(page, true);
});

test('OBJ-10 AK4: with the plus in a column and the one of a card should put cards below each other', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Cards');
  await insert(page, 'Kanban board');
  await expect(page.getByRole('textbox', { name: /^Kanban board/ })).toBeFocused();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Add a card to “In progress”', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
  await page.keyboard.type('Dig');
  await page.keyboard.press('Escape');
  await bar(page).getByRole('button', { name: 'Add a card below' }).click();
  await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
  await page.keyboard.type('Water');
  await page.keyboard.press('Escape');

  const settledBoxOf = async (name: RegExp) => {
    const object = objectOn(page, name);
    await settledCenterOf(object);
    return boxOf(object);
  };
  const [dig, water, kanban] = await Promise.all([
    settledBoxOf(/^Card, White: Dig/),
    settledBoxOf(/^Card, White: Water/),
    settledBoxOf(/^Kanban board/),
  ]);
  expect(water.x).toBeCloseTo(dig.x, 0);
  expect(water.y).toBeGreaterThan(dig.y + dig.height);
  // The middle one of three columns.
  expect(dig.x + dig.width / 2).toBeCloseTo(kanban.x + kanban.width / 2, -1);
});

test('OBJ-10 AK1: with typing right after inserting a kanban board should lose no letter', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'At once');
  await insert(page, 'Kanban board');

  await page.keyboard.type('Party');
  await page.keyboard.press('Escape');

  await expect(objectOn(page, 'Kanban board: Party')).toBeVisible();
});

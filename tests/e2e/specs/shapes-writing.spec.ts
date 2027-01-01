import { expect } from '@playwright/test';
import { clickObject, expectAt, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { bar, placeEllipse } from '../support/shapes.ts';
import { chooseColor } from '../support/colors.ts';

test('UX 5.3: with another shape chosen for a clicked shape should go on writing at once', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Resume'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 300, 'Go');
  await page.mouse.click(700, 100);
  await clickObject(page, 'Ellipse: Go');

  await bar(page).getByRole('button', { name: 'Change shape' }).click();
  await page.getByRole('button', { name: 'Hexagon' }).last().click();
  await page.keyboard.type(' on');

  await expect(objectOn(page, 'Hexagon: Go on')).toBeVisible();
});

test('UX 5.3: with a colour chosen in a panel that stays open should still go on writing', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Colour'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 300, 'Go');
  await page.mouse.click(700, 100);
  await clickObject(page, 'Ellipse: Go');

  await bar(page).getByRole('button', { name: 'Fill' }).click();
  await page.getByRole('group', { name: 'Fill' }).getByRole('button', { name: 'Mint' }).click();
  await page.keyboard.type(' on, now');

  await expect(objectOn(page, 'Ellipse: Go on, now')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('UX 5.3: with a colour chosen for a clicked note should go on writing at once', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Note colour'));
  await writeNotes(page, 'One');
  await page.mouse.click(200, 600);
  await clickObject(page, 'Note, Straw: One');

  await chooseColor(bar(page), 'Mint');
  await page.keyboard.type(' on');

  await expect(objectOn(page, 'Note, Mint: One on')).toBeVisible();
});

test('UX 5.3: with keys pressed faster than they are let go should keep all of them in order', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Fast'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 300, 'Go');
  await page.mouse.click(700, 100);
  await clickObject(page, 'Ellipse: Go');

  await page.keyboard.down(' ');
  await page.keyboard.down('o');
  await page.keyboard.up(' ');
  await page.keyboard.up('o');
  await page.keyboard.type('n');

  await expect(objectOn(page, 'Ellipse: Go on')).toBeVisible();
});

test('UX 5.3: with the space bar held on a clicked shape should move the board and write nothing', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Hand'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 300, 'Go');
  await page.mouse.click(700, 100);
  await clickObject(page, 'Ellipse: Go');

  await page.keyboard.down(' ');
  await page.mouse.move(700, 500);
  await page.mouse.down();
  await page.mouse.move(800, 550, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up(' ');

  await expectAt(objectOn(page, 'Ellipse: Go'), 400, 350);
  await page.keyboard.type('!');
  await expect(objectOn(page, 'Ellipse: Go!')).toBeVisible();
});

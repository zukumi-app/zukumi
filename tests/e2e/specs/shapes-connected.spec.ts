import { expect } from '@playwright/test';
import {
  centerOf,
  clickObject,
  objectOn,
  openBoardPage,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { mod, bar, placeEllipse } from '../support/shapes.ts';

test('OBJ-04 AK9: with a click on a connection point should add the same shape there, in one step', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Follow'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 200, 'First');

  // The point lies 20 pixels beside the shape, which is 180 wide.
  await page.mouse.click(200 + 90 + 20, 200);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Second');
  await page.keyboard.press('Escape');

  await expect(objectOn(page, 'Ellipse: Second')).toBeVisible();
  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
  await page.keyboard.press(`${mod}+z`);
  await page.keyboard.press(`${mod}+z`);
  await expect(objectOn(page, /^(Connector|Ellipse: Second)/)).toHaveCount(0);
});

test('OBJ-04 AK9: with a second click on the same point should add a branch beside the first', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Branches'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 200, 'First');
  await page.mouse.click(200 + 90 + 20, 200);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Upper');
  await page.keyboard.press('Escape');
  await clickObject(page, 'Ellipse: First');
  const first = await centerOf(objectOn(page, 'Ellipse: First'));

  await page.mouse.click(first.x + 90 + 20, first.y);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Lower');
  await page.keyboard.press('Escape');

  const upper = await centerOf(objectOn(page, 'Ellipse: Upper'));
  const lower = await centerOf(objectOn(page, 'Ellipse: Lower'));
  expect(Math.abs(lower.x - upper.x)).toBeLessThanOrEqual(1);
  expect(lower.y - upper.y).toBeGreaterThan(120);
  await expect(objectOn(page, /^Connector/)).toHaveCount(2);
});

test('OBJ-04 AK14: with Ctrl or ⌘ and the arrows should build a flow without leaving the board', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Arrows'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 400, 200, 'First');
  const address = page.url();

  await page.keyboard.press(`${mod}+ArrowDown`);
  await expect(writingField(page)).toBeFocused();
  await expect(objectOn(page, /^Ellipse/)).toHaveCount(2);
  await page.keyboard.press(`${mod}+ArrowLeft`);
  await expect(objectOn(page, /^Ellipse/)).toHaveCount(3);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Last');
  await page.keyboard.press(`${mod}+ArrowLeft`);
  await page.keyboard.type('At ');
  await page.keyboard.press('Escape');

  await expect(objectOn(page, 'Ellipse: At Last')).toBeVisible();
  await expect(objectOn(page, /^Ellipse/)).toHaveCount(3);
  await expect(objectOn(page, /^Connector/)).toHaveCount(2);
  expect(page.url()).toBe(address);
});

test('OBJ-04 AK4: with a connector let go over nothing should offer what comes next', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Offer'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 200, 'First');
  const draw = async (x: number, y: number) => {
    await page.mouse.move(200 + 90 + 20, 200);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByRole('menu')).toBeVisible();
  };

  await draw(420, 420);
  await expect(page.getByRole('menuitem')).toHaveText(['Same shape', 'Diamond', 'Note', 'Text']);
  await page.getByRole('menuitem', { name: 'Diamond' }).click();
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Decide');
  await page.keyboard.press('Escape');
  await expect(objectOn(page, 'Diamond: Decide')).toBeVisible();

  await clickObject(page, 'Ellipse: First');
  await draw(330, 120);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, /^Connector/)).toHaveCount(2);
});

test('OBJ-04 AK6: with two shapes selected should connect them with one click', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Connect'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 200, 'First');
  await placeEllipse(page, 200, 420, 'Second');
  await clickObject(page, 'Ellipse: First');
  await page.keyboard.down('Shift');
  await clickObject(page, 'Ellipse: Second');
  await page.keyboard.up('Shift');

  await bar(page).getByRole('button', { name: 'Connect' }).click();

  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
});

test('OBJ-04 AK6: with "Connect to …" in the menu should connect an object without dragging', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Menu'));
  await writeNotes(page, 'One', 'Two');
  await clickObject(page, 'Note, Straw: One');
  await bar(page).getByRole('button', { name: 'More', exact: true }).click();

  await page.getByRole('menuitem', { name: 'Connect to …' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click();

  await expect(dialog).toHaveCount(0);
  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
});

test('OBJ-04 AK14: with Ctrl or ⌘ and an arrow held should add only one object', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Held'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 200, 'First');
  await page.keyboard.down(mod);

  // Every further press without letting go is a repetition for the page.
  for (let press = 0; press < 5; press += 1) await page.keyboard.down('ArrowDown');
  await page.keyboard.up('ArrowDown');
  await page.keyboard.up(mod);

  await expect(writingField(page)).toBeFocused();
  // What is written now lands behind everything the keys have added.
  await page.keyboard.type('Next');
  await page.keyboard.press('Escape');
  await expect(objectOn(page, 'Ellipse: Next')).toBeVisible();
  await expect(objectOn(page, /^Ellipse/)).toHaveCount(2);
  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
});

test('OBJ-04 AK6: with the keyboard alone should connect two objects in the dialog', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Dialog'));
  await writeNotes(page, 'One', 'Two');
  await page.getByRole('button', { name: 'Connector', exact: true }).focus();

  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Connect', exact: true }).focus();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
});

test('OBJ-04 AK6, BAR-03 AK1: with "Connect" and a click on another shape should connect them', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Point'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 500, 'First');
  await placeEllipse(page, 200, 250, 'Second');

  await bar(page).getByRole('button', { name: 'Connect' }).click();
  await page.mouse.move(200, 400);
  await page.mouse.click(200, 500);

  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
});

test('OBJ-04 AK5: with two shapes just connected should leave both visible below the bar', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Uncovered'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 300, 'First');
  await placeEllipse(page, 440, 300, 'Second');

  await page.keyboard.press('l');
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await page.mouse.move(440, 300, { steps: 8 });
  await page.mouse.up();

  await expect(bar(page).getByRole('button', { name: 'Line', exact: true })).toBeVisible();
  const box = await bar(page).boundingBox();
  // Both shapes are 120 high, around the same line.
  expect(box !== null && (box.y + box.height <= 240 || box.y >= 360)).toBe(true);
});

test('ZFL-10 AK7: with the connector dragged onto a shape should begin there and end with a click', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Line'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 500, 'First');
  await placeEllipse(page, 200, 250, 'Second');
  const tool = await centerOf(page.getByRole('button', { name: 'Connector', exact: true }));

  await page.mouse.move(tool.x, tool.y);
  await page.mouse.down();
  await page.mouse.move(200, 500, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(200, 400);
  await page.mouse.click(200, 250);

  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
});

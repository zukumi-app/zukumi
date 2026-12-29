import { expect } from '@playwright/test';
import {
  centerOf,
  chooseWithin,
  moveLikeAHand,
  objectOn,
  openBoardPage,
  settledCenterOf,
  showUnitsAsPixels,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { mod, bar, sizeOf, placeEllipse } from '../support/shapes.ts';

test('ZFL-08 AK1, OBJ-14 AK8: with shapes selected should line them up from the bar', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Align'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 200, 'First');
  await placeEllipse(page, 300, 420, 'Second');
  await page.keyboard.press(`${mod}+a`);

  await bar(page).getByRole('button', { name: 'Arrange' }).click();
  await page.getByRole('button', { name: 'Align left' }).click();

  await expect
    .poll(async () => {
      const [first, second] = await Promise.all(
        ['Ellipse: First', 'Ellipse: Second'].map((name) => objectOn(page, name).boundingBox()),
      );
      return Math.round((first?.x ?? 0) - (second?.x ?? 1));
    })
    .toBe(0);
});

test('ZFL-08 AK6: with "Send to back" chosen from the menu should lie below everything else', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Layers'));
  await writeNotes(page, 'One');
  const note = objectOn(page, 'Note, Straw: One');
  const { x, y } = await settledCenterOf(note);
  await placeEllipse(page, x, y, 'Cover');
  await page.mouse.click(x, y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Arrange', exact: true }).click();
  const entry = page.getByRole('menuitem', { name: 'Send to back' });
  await moveLikeAHand(page, entry);

  await entry.click();

  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await page.mouse.click(x, y);
  await expect(note).toHaveAttribute('aria-current', 'true');
});

test('ZFL-08 AK5, OBJ-14 AK8: with a grid should show it first and take it back in one step', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Grid'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 200, 'First');
  await placeEllipse(page, 320, 420, 'Second');
  const second = objectOn(page, 'Ellipse: Second');
  const before = await centerOf(second);
  await page.keyboard.press(`${mod}+a`);

  await bar(page).getByRole('button', { name: 'Arrange' }).click();
  // The handle beside the selection has the same name.
  await page.getByRole('dialog').getByRole('button', { name: 'Arrange as grid' }).click();
  const grid = page.getByRole('group', { name: 'Arrange as grid' });
  await expect(grid.getByText('2 columns')).toBeVisible();
  await expectAccessible(page);
  await grid.getByRole('button', { name: 'Fewer columns' }).click();
  await expect(grid.getByText('1 column')).toBeVisible();
  expect(await centerOf(second)).toEqual(before);
  await grid.getByRole('button', { name: 'Apply' }).click();

  await expect(grid).toHaveCount(0);
  await expect.poll(async () => (await centerOf(second)).x).not.toBe(before.x);
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(async () => (await centerOf(second)).x).toBe(before.x);
});

test('OBJ-05 AK4: with a frame around the selection should write its title and keep the objects', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Around'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 250, 'Inside');
  const before = await centerOf(objectOn(page, 'Ellipse: Inside'));

  await bar(page).getByRole('button', { name: 'More', exact: true }).click();
  await chooseWithin(page, 'Arrange', 'Frame around selection');
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Group work');
  await page.keyboard.press('Escape');

  await expect(objectOn(page, 'Frame: Group work')).toBeVisible();
  expect(await centerOf(objectOn(page, 'Ellipse: Inside'))).toEqual(before);
});

test('ZFL-09 AK1: with a shape locked should keep its look and offer to unlock it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Lock'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 250, 'Fixed');

  await bar(page).getByRole('button', { name: 'Lock' }).click();

  await expect(bar(page).getByRole('button', { name: 'Fill' })).toHaveCount(0);
  await expect(bar(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await bar(page).getByRole('button', { name: 'Unlock' }).click();
  await expect(bar(page).getByRole('button', { name: 'Fill' })).toBeVisible();
});

test('ZFL-06 AK3: with numbers entered should change size and angle, each in one step', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Numbers'));
  await writeNotes(page, 'One');
  await showUnitsAsPixels(page);
  await placeEllipse(page, 300, 300, 'Exact');
  await bar(page).getByRole('button', { name: 'More', exact: true }).click();
  await chooseWithin(page, 'Arrange', 'Size and position …');
  const width = page.getByRole('spinbutton', { name: 'Width' });
  await expect(width).toHaveValue('180');
  await expectAccessible(page);

  await width.fill('240');
  await width.press('Enter');
  await expect.poll(async () => (await sizeOf(objectOn(page, 'Ellipse: Exact'))).width).toBe(240);
  await page.getByRole('spinbutton', { name: 'Angle' }).fill('90');
  await page.getByRole('spinbutton', { name: 'Angle' }).press('Enter');
  await expect
    .poll(() => sizeOf(objectOn(page, 'Ellipse: Exact')))
    .toEqual({ width: 120, height: 240 });
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${mod}+z`);

  await expect.poll(async () => (await sizeOf(objectOn(page, 'Ellipse: Exact'))).width).toBe(240);
});

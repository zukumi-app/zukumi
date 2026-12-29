import { expect } from '@playwright/test';
import { centerOf, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { mod, placeEllipse } from '../support/shapes.ts';

test('ZFL-16 AK1, OBJ-14 AK9: with a shape duplicated should copy its text, and take it back in one step', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Duplicate'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 250, 'Twice');

  await page.keyboard.press(`${mod}+d`);
  await expect(objectOn(page, 'Ellipse: Twice')).toHaveCount(2);
  await page.keyboard.press(`${mod}+z`);

  await expect(objectOn(page, 'Ellipse: Twice')).toHaveCount(1);
});

test('ZFL-16 AK2, OBJ-14 AK9: with a shape copied should paste it under the pointer on another board', async ({
  signIn,
  baseURL,
  browserName,
}) => {
  const mira = await signIn('mira');
  if (browserName === 'chromium') {
    await mira.grantPermissions(['clipboard-read', 'clipboard-write']);
  }
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'From'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 250, 'Travels');
  await page.keyboard.press(`${mod}+c`);
  const other = await openBoardPage(mira, await createBoard(mira, baseURL, 'To'));
  await writeNotes(other, 'Two');

  // Clear of the bar over the note, which is not part of the board.
  await other.mouse.move(320, 480);
  await other.keyboard.press(`${mod}+v`);

  const pasted = objectOn(other, 'Ellipse: Travels');
  await expect(pasted).toBeVisible();
  const { x, y } = await centerOf(pasted);
  expect([Math.round(x), Math.round(y)]).toEqual([320, 480]);
});

test('ZFL-16 AK2: with a shape pasted where it lies should not hide the original', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Same place'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 250, 'Again');
  await page.keyboard.press(`${mod}+c`);

  await page.keyboard.press(`${mod}+v`);
  await expect(objectOn(page, 'Ellipse: Again')).toHaveCount(2);
  await page.keyboard.press(`${mod}+v`);
  await expect(objectOn(page, 'Ellipse: Again')).toHaveCount(3);

  const places = await Promise.all(
    (await objectOn(page, 'Ellipse: Again').all()).map((one) => centerOf(one)),
  );
  expect(new Set(places.map(({ x }) => Math.round(x))).size).toBe(3);
});

test('ZFL-16 AK1: with a copy moved and copied again should repeat the distance', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Repeat'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 200, 'Row');
  await page.keyboard.press(`${mod}+d`);
  await expect(objectOn(page, 'Ellipse: Row')).toHaveCount(2);
  await page.mouse.move(220, 220);
  await page.mouse.down();
  await page.mouse.move(400, 210, { steps: 5 });
  await page.mouse.up();

  await page.keyboard.press(`${mod}+d`);
  await expect(objectOn(page, 'Ellipse: Row')).toHaveCount(3);

  const places = await Promise.all(
    (await objectOn(page, 'Ellipse: Row').all()).map((one) => centerOf(one)),
  );
  const [first = 0, second = 0, third = 0] = places.map(({ x }) => x).sort((a, b) => a - b);
  expect(Math.abs(third - second - (second - first))).toBeLessThanOrEqual(1);
});

test('ZFL-16 AK1, OBJ-14 AK9: with Alt held while dragging should leave the original and lay down a copy', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Alt'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 300, 'Copied');

  await page.keyboard.down('Alt');
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await page.mouse.move(400, 480, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Alt');

  await expect(objectOn(page, 'Ellipse: Copied')).toHaveCount(2);
});

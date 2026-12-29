import { expect, type Locator } from '@playwright/test';
import { openBoardPage } from '../board-page.ts';
import { fullField, holdFieldBack, plainField } from '../first-field.ts';
import { createBoard, test } from '../real-server.ts';
import { savedText } from '../typing-together.ts';

const loseFocus = (field: Locator): Promise<void> =>
  field.evaluate((element) => {
    if (element instanceof HTMLElement) element.blur();
  });

test('BRD-03 AK1, Q-08: with the focus lost before the field is there should open it all the same', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const release = await holdFieldBack(mira);
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Lost early'));
  await expect(plainField(page)).toBeFocused();
  await loseFocus(plainField(page));

  release();

  await expect(fullField(page)).toBeFocused();
});

test('BRD-03 AK1, Q-08: with the focus lost should write every character in the open note', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Lost focus');
  const release = await holdFieldBack(mira);
  const page = await openBoardPage(mira, board);
  await expect(plainField(page)).toBeFocused();
  await loseFocus(plainField(page));
  await page.keyboard.type('new ');
  release();
  await expect(fullField(page)).toBeFocused();
  await loseFocus(fullField(page));

  await page.keyboard.type('ladders');

  await expect(fullField(page)).toHaveText('new ladders');
  await expect.poll(() => savedText(page, board)).toBe('new ladders');
});

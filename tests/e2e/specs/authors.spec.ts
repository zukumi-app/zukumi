import { expect } from '@playwright/test';
import {
  objectOn,
  openBoardPage,
  openBoardSettings,
  settledCenterOf,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, idOf, test } from '../real-server.ts';

const stored = 'Names stay stored, but they are not shown.';

test.describe('authors of notes', () => {
  test('NOT-07 AK1: with names switched off should name nobody, for everybody on the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Names');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'One');
    const other = await openBoardPage(mira, board);
    const named = /^Note, Straw: One\. Author: Mira/;
    await expect(objectOn(page, named)).toBeVisible();
    await expect(objectOn(other, named)).toBeVisible();

    const settings = await openBoardSettings(page);
    await expectAccessible(page);
    await expect(settings).toContainText(stored);
    await settings.getByRole('radio', { name: 'Never' }).click();
    await expect(settings.getByRole('radio', { name: 'Never' })).toBeChecked();
    await page.keyboard.press('Escape');

    await expect(objectOn(page, /^Note, Straw: One$/)).toBeVisible();
    await expect(objectOn(other, /^Note, Straw: One$/)).toBeVisible();
    const response = await mira.request.get(`/api/boards/${board}/document`);
    const { objects } = (await response.json()) as {
      objects: { props: { author: string | null } }[];
    };
    expect(objects.map(({ props }) => props.author)).toEqual([await idOf(mira)]);
  });

  test('NOT-07 AK1: with names always shown should draw them without a pointer, else only below it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Names'));
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');
    const note = objectOn(page, /^Note, Straw: One/);
    const { x, y } = await settledCenterOf(note);
    const footer = async () => {
      const picture = await page.screenshot({
        clip: { x: x - 60, y: y + 78, width: 120, height: 20 },
      });
      return picture.toString('base64');
    };
    await page.mouse.move(100, 150);
    const unnamed = await footer();

    await page.mouse.move(x, y);
    await expect.poll(footer).not.toBe(unnamed);
    const named = await footer();
    await page.mouse.move(100, 150);
    await expect.poll(footer).toBe(unnamed);
    await (await openBoardSettings(page)).getByRole('radio', { name: 'Always' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.mouse.move(100, 150);

    await expect.poll(footer).toBe(named);
  });
});

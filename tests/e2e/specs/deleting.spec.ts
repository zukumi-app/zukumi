import { expect } from '@playwright/test';
import { clickObject, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

test.describe('deleting', () => {
  test('ZFL-13: with something else done after deleting should no longer offer to undo that', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Offer'));
    await writeNotes(page, 'One', 'Two');
    await page.keyboard.press('Escape');
    await clickObject(page, 'Note, Straw: Two');
    await page.keyboard.press('Delete');
    const offer = page.getByText('1 object deleted.');
    await expect(offer).toBeVisible();

    await clickObject(page, 'Note, Straw: One');
    await page.keyboard.press('ArrowRight');

    await expect(offer).toHaveCount(0);
  });
});

test.describe('deleting notes of others', () => {
  test('ZFL-09 AK4: with more than 20 notes of others selected should name their number first', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Many', jonas);
    const theirs = await openBoardPage(jonas, board);
    await theirs.keyboard.press('Escape');
    await theirs.getByRole('button', { name: 'Notes from a list' }).click();
    const panel = theirs.getByRole('dialog', { name: 'Notes from a list' });
    await panel
      .getByRole('textbox')
      .fill(Array.from({ length: 21 }, (_, index) => `Idea ${String(index)}`).join('\n'));
    await panel.getByRole('button', { name: 'Insert', exact: true }).click();
    const page = await openBoardPage(mira, board);
    const notes = objectOn(page, /Idea/);
    await expect(notes).toHaveCount(21);

    await page.keyboard.press(`${mod}+a`);
    await page.keyboard.press('Delete');

    const question = page.getByRole('dialog', { name: 'Delete 21 notes that are not yours?' });
    await expect(question).toBeVisible();
    await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
    // An open question hides the board from screen readers, the notes are still there.
    const behind = page.getByRole('group', { name: /Idea/, includeHidden: true });
    await expect(behind).toHaveCount(21);
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(notes).toHaveCount(21);

    await page.keyboard.press('Delete');
    await question.getByRole('button', { name: 'Delete 21 notes' }).click();
    await expect(notes).toHaveCount(0);
  });

  test('ZFL-09 AK4: with own notes selected should delete them at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Own'));
    await writeNotes(page, 'One', 'Two');

    await page.keyboard.press(`${mod}+a`);
    await page.keyboard.press('Delete');

    await expect(objectOn(page, /Note/)).toHaveCount(0);
  });
});

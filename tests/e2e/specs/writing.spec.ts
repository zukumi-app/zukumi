import { expect, type Page } from '@playwright/test';
import {
  clickObject,
  expectAt,
  objectOn,
  openBoardPage,
  openBoardSettings,
  pasteInto,
  settledCenterOf,
  showUnitsAsPixels,
  statusLine,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { selectOption } from '../fixtures.ts';
import { speak } from '../language.ts';
import { fullField, holdFieldBack, pasteTooMuch, plainField } from '../first-field.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { savedText } from '../typing-together.ts';

if (needsServer) {
  test('BRD-03 AK1: with an empty board should write into a note with the first character', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.type('Bring a ladder');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: Bring a ladder')).toBeVisible();
    await page.reload();
    await expect(objectOn(page, 'Note, Straw: Bring a ladder')).toBeVisible();
  });

  test('NOT-05 AK1: with Tab should lead on to the next note on the right', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));

    await writeNotes(page, 'One', 'Two', 'Three');
    await showUnitsAsPixels(page);

    const one = await settledCenterOf(objectOn(page, 'Note, Straw: One'));
    // Two notes of 200 with a gap of 20 lie between the middles.
    await expectAt(objectOn(page, 'Note, Straw: Three'), one.x + 440, one.y);
  });

  test('ZUS-01 AK1: with one person writing should show the text to the other', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Writing', aylin);
    const page = await openBoardPage(mira, board);
    const other = await openBoardPage(aylin, board);

    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Seen by both');

    await expect(objectOn(other, 'Note, Straw: Seen by both')).toBeVisible();
    // The invitation of the other person has made room for the first note.
    await expect(writingField(other)).toHaveCount(0);
  });

  test('ZFL-13 AK1: with undo after writing should take back the text and repeat it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));
    await writeNotes(page, 'One', 'Two');

    await page.keyboard.press('ControlOrMeta+z');
    await expect(objectOn(page, 'Note, Straw: Two')).toHaveCount(0);
    await expect(objectOn(page, 'Note, Straw: empty')).toBeVisible();

    await page.keyboard.press('ControlOrMeta+Shift+z');

    await expect(objectOn(page, 'Note, Straw: Two')).toBeVisible();
  });

  test('with a note clicked and a character typed should go on writing at its end', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));
    await writeNotes(page, 'One', 'Two');
    await clickObject(page, 'Note, Straw: One');
    // From here on the first character continues the text.
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.type('s and more');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: Ones and more')).toBeVisible();
  });

  test('with a text just opened and the caret sent to its beginning should go on writing there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Beginning'));
    await writeNotes(page, 'One');
    const toBeginning = process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home';

    // All at once, faster than the editor trusts a caret there by itself.
    await page.keyboard.press('Enter');
    await page.keyboard.press(toBeginning);
    await page.keyboard.type('No');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: NoOne')).toBeVisible();
  });

  test('with a note clicked and Delete pressed should delete it instead of writing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));
    await writeNotes(page, 'One', 'Two');
    await clickObject(page, 'Note, Straw: One');
    // From here on the first character continues the text.
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.press('Delete');

    await expect(objectOn(page, 'Note, Straw: One')).toHaveCount(0);
    await expect(page.getByText('1 object deleted.')).toBeVisible();
  });

  test('ZUS-01 AK4: with the note deleted by someone else should keep the text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Writing', aylin);
    const page = await openBoardPage(mira, board);
    const other = await openBoardPage(aylin, board);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Important');
    await expect(objectOn(other, 'Note, Straw: Important')).toBeVisible();

    await clickObject(other, 'Note, Straw: Important');
    await other.keyboard.press('Delete');

    await expect(writingField(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Something was not saved' }).click();
    await expect(page.getByRole('dialog')).toContainText('Important');
  });

  test('OBJ-01 AK7: with formatted text pasted should keep only its characters', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));

    await pasteInto(page, 'Bold', '<b>Bold</b><img src="x">');

    await expect(writingField(page)).toHaveText('Bold');
    await expect(writingField(page).locator('b, img')).toHaveCount(0);
  });

  test('with more pasted than a text can hold should say so and leave the text as it is', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Plan');

    await pasteInto(page, 'a'.repeat(10_000));

    await expect(page.getByText('A text can have up to 10,000 characters.')).toBeVisible();
    await expect(writingField(page)).toHaveText('Plan');
  });

  test('Q-08: with more pasted than a text can hold while the field loads should say so and take nothing of it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Long text');
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, board);
    await expect(plainField(page)).toBeFocused();
    await page.keyboard.type('Plan');

    await pasteTooMuch(plainField(page));

    await expect(page.getByText('A text can have up to 10,000 characters.')).toBeVisible();
    release();
    await expect(fullField(page)).toHaveText('Plan');
  });

  test('ZFL-12 AK2: with characters that need Alt or AltGr on German keyboards should write them', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Characters');
    const page = await openBoardPage(mira, board);
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.type('a [ ] { } | @ \\ ~ €');
    await page.keyboard.press('Escape');

    await expect.poll(() => savedText(page, board)).toBe('a [ ] { } | @ \\ ~ €');
  });

  test('SPR-03 AK2: with people who read different languages should break the same lines for both', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Lines', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Straßenbahnhaltestellenverzeichnis for everybody');
    const other = await openBoardPage(aylin, board);
    await speak(other, 'de');
    const linesOn = async (of: Page) => {
      await clickObject(of, /Straßenbahn/);
      const lines = of.locator('.writing-field .line-end');
      await expect(lines.first()).toBeVisible();
      return lines.allTextContents();
    };

    const [english, german] = [await linesOn(page), await linesOn(other)];

    expect(english.length).toBeGreaterThan(1);
    expect(german).toEqual(english);
  });

  test('ZFL-13 AK4: with the page reloaded in the same tab should still take back the last step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Reload'));
    await writeNotes(page, 'One', 'Two');
    // The last note is still selected.
    await page.keyboard.press('Delete');
    await expect(objectOn(page, 'Note, Straw: Two')).toHaveCount(0);
    await expect(statusLine(page, 'Saved')).toBeVisible();

    await page.reload();
    await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();

    await expect(objectOn(page, 'Note, Straw: Two')).toBeVisible();
  });

  test('NOT-05 AK3: with ten notes written by keyboard should keep all of them in view', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Ten notes'));
    const words = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'] as const;

    await writeNotes(page, 'Zero', ...words);

    await expect(objectOn(page, /^Note, Straw: \w+\. Author: Mira/)).toHaveCount(10);
    await expect(objectOn(page, 'Note, Straw: Zero')).toBeInViewport({ ratio: 1 });
    await expect(objectOn(page, 'Note, Straw: Nine')).toBeInViewport({ ratio: 1 });
  });

  test('BAR-04 AK1: with five notes written and one recoloured should need no pointer', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Task two'));
    await writeNotes(page, 'One', 'Two', 'Three', 'Four', 'Five');

    await page.keyboard.press('F6');
    await expect(page.getByRole('button', { name: 'Square' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: 'Colour', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Straw' })).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');

    await expect(objectOn(page, 'Note, Mint: Five')).toBeVisible();
    await expect(objectOn(page, /^Note, Straw/)).toHaveCount(4);
  });

  test('OBJ-01: with the note just left clicked again should go on writing in it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Again'));
    await writeNotes(page, 'One');
    await clickObject(page, 'Note, Straw: One');
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.type('ness');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: Oneness')).toBeVisible();
  });

  test('NOT-05 AK1, BAR-05 AK1: with Ctrl and Enter should lead on below and say so', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Below'));
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('One');

    await page.keyboard.press('Control+Enter');
    await expect(page.locator('p[aria-live="polite"]')).toContainText('Note added, next to “One”.');
    await page.keyboard.type('Two');
    await page.keyboard.press('Escape');
    await showUnitsAsPixels(page);

    const one = await settledCenterOf(objectOn(page, 'Note, Straw: One'));
    await expectAt(objectOn(page, 'Note, Straw: Two'), one.x, one.y + 220);
  });

  test('BRD-03 AK2: with a board emptied again should not invite on the next visit', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Emptied'));
    await writeNotes(page, 'One');
    await page.keyboard.press('Delete');
    await expect(objectOn(page, /./)).toHaveCount(0);
    await expect(statusLine(page, 'Saved')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
    await page.getByRole('button', { name: 'Zoom in' }).click();

    await expect(page.getByRole('button', { name: /^Zoom 135%/ })).toBeVisible();
    await expect(objectOn(page, /./)).toHaveCount(0);
    await expect(writingField(page)).toHaveCount(0);
  });

  test('NOT-04 AK4: with the language of the board changed should break lines by its rules at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Rules'));
    await writeNotes(page, 'Straßenbahnhaltestellenverzeichnis');
    const lines = page.locator('.writing-field .line-end');
    await clickObject(page, /Straßenbahn/);
    await expect(writingField(page)).toBeFocused();
    const before = await lines.allTextContents();
    await page.keyboard.press('Escape');

    const settings = await openBoardSettings(page);
    await selectOption(page, 'Language of the board', 'Deutsch');
    await page.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);
    await clickObject(page, /Straßenbahn/);
    await expect(writingField(page)).toBeFocused();

    await expect.poll(() => lines.allTextContents()).not.toEqual(before);
  });
}

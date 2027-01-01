import { expect, type Locator, type Page } from '@playwright/test';
import {
  clickObject,
  expectAt,
  objectOn,
  openBoardPage,
  settledCenterOf,
  showBoard,
  showUnitsAsPixels,
  untilCaughtUp,
  writeNotes,
} from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** Also found while a dialog hides the rest of the page from screen readers. */
function toolButton(page: Page, name: string): Locator {
  return page.getByRole('button', { name, exact: true, includeHidden: true });
}

/** Two frames, after which every answer to a key is on the page. */
async function nextPicture(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(resolve);
        });
      }),
  );
}

if (needsServer) {
  test('ZFL-12 AK1: with the focus in the header should still choose a tool with its key', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keys'));
    await writeNotes(page, 'One');
    await page.getByRole('link', { name: 'To the overview' }).focus();

    await page.keyboard.press('n');

    await expect(toolButton(page, 'Note')).toHaveAttribute('aria-pressed', 'true');
  });

  test('ZFL-12 AK1: with the focus in a field should write the letter and keep the tool', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keys'));
    await writeNotes(page, 'One');
    await page.getByLabel('Name of the board').fill('Pla');

    await page.keyboard.press('n');

    await expect(page.getByLabel('Name of the board')).toHaveValue('Plan');
    await nextPicture(page);
    await expect(toolButton(page, 'Select')).toHaveAttribute('aria-pressed', 'true');
  });

  test('ZFL-12 AK1: with a dialog open should keep the tool', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keys'));
    await writeNotes(page, 'One');
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog')).toBeVisible();

    await page.keyboard.press('n');

    await nextPicture(page);
    await expect(toolButton(page, 'Select')).toHaveAttribute('aria-pressed', 'true');
  });

  test('ZFL-12 AK1: with the message about lost access over the board should keep the tool', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Keys', aylin);
    await writeNotes(await openBoardPage(mira, board), 'One');
    const page = await aylin.newPage();
    await Promise.all([untilCaughtUp(page), showBoard(page, board)]);
    await mira.request.delete(`/api/boards/${board}/access/${await idOf(aylin)}`, {
      headers: { origin: baseURL ?? '' },
    });
    const message = page.getByRole('alertdialog');
    await expect(message).toBeVisible();

    await page.keyboard.press('n');

    await nextPicture(page);
    await expect(toolButton(page, 'Select')).toHaveAttribute('aria-pressed', 'true');
    await expect(message).toBeFocused();
  });

  test('ZFL-12 AK1: with a locked note clicked should take a letter as a shortcut', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keys'));
    await writeNotes(page, 'One');
    await page.keyboard.press('ControlOrMeta+Shift+L');
    await clickObject(page, /One.*Locked/);

    await page.keyboard.press('t');

    await expect(toolButton(page, 'Text')).toHaveAttribute('aria-pressed', 'true');
    await expect(objectOn(page, /One.*Locked/)).toHaveCount(1);
  });

  test('ZFL-12 AK1: with nothing but the right to view should take a letter as a shortcut', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = [await signIn('mira'), await signIn('emil')];
    const board = await createBoard(mira, baseURL, 'Keys');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    await writeNotes(await openBoardPage(mira, board), 'One');
    const page = await emil.newPage();
    // Without the right to edit there are no tools.
    await page.goto(`/boards/${board}`);
    await expect(page.getByText('You can only view this board.')).toBeVisible();
    await clickObject(page, 'Note, Straw: One');

    await page.keyboard.press('m');

    await expect(page.getByRole('img', { name: /^Overview map/ })).toBeVisible();
  });

  test('ZFL-12 AK3: with own keys for a tool should show them in tooltip, menu and overview', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const chord = { mod: false, shift: false, alt: false };
    await ownPreferences(page, {
      toolbarLabels: 'never',
      shortcuts: { note: { key: 'j', ...chord }, duplicate: { key: 'q', ...chord } },
    });
    await showBoard(page, await createBoard(mira, baseURL, 'Keys'));
    await writeNotes(page, 'One');

    await toolButton(page, 'Note').hover();
    await expect(page.getByRole('tooltip').locator('kbd')).toHaveText('J');
    await clickObject(page, 'Note, Straw: One');
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Duplicate' }).locator('kbd')).toHaveText('Q');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('?');

    const rows = page.getByRole('dialog').locator('dl > div');
    const keysOf = (name: string) =>
      rows.filter({ hasText: new RegExp(`^${name}`) }).locator('kbd');
    await expect(keysOf('Note').first()).toHaveText('J');
    await expect(keysOf('Duplicate').first()).toHaveText('Q');
  });

  test('PER-05 AK2: with a larger step chosen should move the selection by it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { nudgeStep: 20 });
    await showBoard(page, await createBoard(mira, baseURL, 'Keys'));
    await writeNotes(page, 'One');
    await showUnitsAsPixels(page);
    const note = objectOn(page, 'Note, Straw: One');
    const before = await settledCenterOf(note);

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');

    await expectAt(note, before.x + 20, before.y + 20);
  });
}

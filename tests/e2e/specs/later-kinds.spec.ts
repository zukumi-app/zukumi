import { readFile } from 'node:fs/promises';
import { expect, type Locator, type Page } from '@playwright/test';
import { clickObject, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { holdEnginePartsBack } from '../engine-parts.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const kanban = (page: Page): Locator => objectOn(page, 'Kanban board: Party');
const note = (page: Page): Locator => objectOn(page, /^Note/);

async function insertKanban(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.keyboard.type('kanban');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: /^Kanban board/ })).toBeFocused();
  await page.keyboard.type('Party');
  await page.keyboard.press('Escape');
  await expect(kanban(page)).toBeVisible();
}

/** Real clipboards ask for permission. */
async function copied(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const data = new DataTransfer();
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.activeElement?.dispatchEvent(event);
    return Object.fromEntries(data.types.map((type) => [type, data.getData(type)]));
  });
}

async function paste(page: Page, content: Record<string, string>): Promise<void> {
  await page.evaluate((parts) => {
    const data = new DataTransfer();
    for (const [type, value] of Object.entries(parts)) data.setData(type, value);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.activeElement?.dispatchEvent(event);
  }, content);
}

async function pastePicture(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(40, 30);
    canvas.getContext('2d')?.fillRect(0, 0, 40, 30);
    const data = new DataTransfer();
    data.items.add(new File([await canvas.convertToBlob()], 'saw.png', { type: 'image/png' }));
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.activeElement?.dispatchEvent(event);
  });
}

if (needsServer) {
  test.describe('kinds of objects whose code arrives late', () => {
    test('Q-08: with a kanban board should appear in the first picture', async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'First picture');
      const first = await openBoardPage(mira, board);
      await writeNotes(first, 'Holz');
      await insertKanban(first);
      const { isAskedFor, release } = await holdEnginePartsBack(mira);
      const page = await mira.newPage();
      const document = page.waitForResponse('**/document');
      await page.goto(`/boards/${board}`);
      await Promise.all([isAskedFor, document]);
      await expect(note(page)).toHaveCount(0);

      release();

      await expect(note(page)).toHaveCount(1);
      // Both at the same time, not one after the other.
      expect(await kanban(page).count()).toBe(1);
    });

    test('Q-08: with a mind map inserted and typed at once should lose no letter', async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const { release } = await holdEnginePartsBack(mira);
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'At once'));
      await writeNotes(page, 'Holz');

      await page.getByRole('button', { name: 'Insert more' }).click();
      await page.keyboard.type('mind map');
      release();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('textbox', { name: /^Mind map topic/ })).toBeFocused();
      await page.keyboard.type('Garden');
      await page.keyboard.press('Escape');

      await expect(objectOn(page, /^Mind map topic: Garden/)).toBeVisible();
      await expect(note(page)).toHaveCount(1);
    });

    test('Q-08: with a kanban board pasted before that should show it afterwards', async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const from = await openBoardPage(mira, await createBoard(mira, baseURL, 'From here'));
      await writeNotes(from, 'Holz');
      await insertKanban(from);
      await clickObject(from, 'Kanban board: Party');
      const content = await copied(from);
      const { release } = await holdEnginePartsBack(mira);
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'To there'));
      await writeNotes(page, 'Leim');

      await paste(page, content);
      await expect(kanban(page)).toHaveCount(0);
      release();

      await expect(kanban(page)).toBeVisible();
    });

    test('Q-08, ZFL-16 AK2: with a line and a picture pasted before that should lose neither', async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const { release } = await holdEnginePartsBack(mira);
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Early paste'));
      await writeNotes(page, 'Leim');

      await paste(page, { 'text/plain': 'Bread' });
      await pastePicture(page);
      await expect(note(page)).toHaveCount(1);
      release();

      await expect(objectOn(page, /^Note.*: Bread/)).toBeVisible();
      await expect(objectOn(page, /^Image/)).toBeVisible();
    });

    test('Q-08, SVE-01: with a kanban board of somebody else should show, find and export it', async ({
      signIn,
      baseURL,
    }) => {
      const [mira, jonas] = await Promise.all([signIn('mira'), signIn('jonas')]);
      const board = await createBoard(mira, baseURL, 'Together');
      await giveRight(mira, baseURL, board, await idOf(jonas), 'edit');
      const other = await openBoardPage(mira, board);
      await writeNotes(other, 'Holz');
      const { release } = await holdEnginePartsBack(jonas);
      const page = await openBoardPage(jonas, board);
      await insertKanban(other);
      await expect(kanban(page)).toHaveCount(0);

      await page.getByRole('banner').getByRole('button', { name: 'Search this board' }).click();
      await page.keyboard.type('party');
      release();

      await expect(kanban(page)).toBeVisible();
      const search = page.getByRole('search', { name: 'Search this board' });
      await expect(search.getByRole('searchbox')).toHaveValue('party');
      await expect(search.getByRole('status')).toContainText('Result 1 of 1');
      await page.keyboard.press('Escape');
      await page.keyboard.press('ControlOrMeta+s');
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('radio', { name: 'Drawing (SVG)' }).click();
      const saving = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Download' }).click();
      const svg = await readFile(await (await saving).path(), 'utf8');
      expect(svg).toContain('>Party</text>');
    });
  });
}

import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { clickObject, inBoardMenu, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, giveRight, idOf, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Board as a file' });

async function openDialog(page: Page): Promise<void> {
  await (
    await inBoardMenu(page, 'Save or insert a board file …', { within: 'Export and files' })
  ).click();
  await expect(dialog(page)).toBeVisible();
}

async function savedFile(page: Page): Promise<string> {
  const waiting = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Save file' }).click();
  return readFile(await (await waiting).path(), 'utf8');
}

const chosen = (content: string) => ({
  name: 'board.json',
  mimeType: 'application/json',
  buffer: Buffer.from(content),
});

if (needsServer) {
  test('SVE-07 AK2, AK3: with a board saved as a file should bring its notes onto another one', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const first = await openBoardPage(mira, await createBoard(mira, baseURL, 'Origin'));
    await writeNotes(first, 'Repair corner', 'Tool wall');
    await openDialog(first);
    const file = await savedFile(first);
    const second = await openBoardPage(mira, await createBoard(mira, baseURL, 'Target'));
    await openDialog(second);

    await dialog(second).getByLabel('File from Zukumi').setInputFiles(chosen(file));
    await dialog(second).getByRole('button', { name: 'Insert 2 objects' }).click();

    await expect(objectOn(second, /Repair corner\. Author: Import/)).toHaveCount(1);
    await expect(objectOn(second, /Tool wall/)).toHaveCount(1);
    expect(file).not.toContain(await idOf(mira));
    await second.reload();
    await expect(objectOn(second, /Repair corner/)).toHaveCount(1);
  });

  test('SVE-07 AK3: with a kind nobody knows should name it and offer the rest', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Origin'));
    await writeNotes(page, 'Repair corner');
    await openDialog(page);
    const file = JSON.parse(await savedFile(page)) as { objects: object[] };
    file.objects.push({ id: crypto.randomUUID(), kind: 'hologram', props: {}, texts: {} });

    await dialog(page)
      .getByLabel('File from Zukumi')
      .setInputFiles(chosen(JSON.stringify(file)));

    await expect(dialog(page).getByText('1 of the unknown kind “hologram”')).toBeVisible();
    await expect(dialog(page).getByRole('button', { name: 'Insert 1 object' })).toBeEnabled();
  });

  test('SVE-07 AK3: with a damaged object should count it instead of dropping it in silence', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Origin'));
    await writeNotes(page, 'Repair corner');
    await openDialog(page);
    const file = JSON.parse(await savedFile(page)) as { objects: { props: object }[] };
    const [note] = file.objects;
    file.objects.push({ ...note, props: { ...note?.props, color: 'plaid' } });
    Object.assign(file.objects[1] ?? {}, { id: crypto.randomUUID() });

    await dialog(page)
      .getByLabel('File from Zukumi')
      .setInputFiles(chosen(JSON.stringify(file)));

    await expect(dialog(page).getByText('1 damaged of the kind “Note”')).toBeVisible();
    await expect(dialog(page).getByRole('button', { name: 'Insert 1 object' })).toBeEnabled();
  });

  test('SVE-07 AK3: with another file should say that it is no board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Origin'));
    await openDialog(page);

    await dialog(page).getByLabel('File from Zukumi').setInputFiles(chosen('{"a":1}'));

    await expect(dialog(page).getByRole('alert')).toHaveText('This is not a board from Zukumi.');
  });

  test('ZUG-10 AK4: with the right to look only should save a file but insert none', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = [await signIn('mira'), await signIn('emil')];
    const board = await createBoard(mira, baseURL, 'Origin');
    await giveRight(mira, baseURL, board, await idOf(emil), 'view');
    const page = await emil.newPage();
    await page.goto(`/boards/${board}`);

    await openDialog(page);

    await expect(dialog(page).getByRole('button', { name: 'Save file' })).toBeEnabled();
    await expect(dialog(page).getByLabel('File from Zukumi')).toHaveCount(0);
  });

  test('ZUG-11 AK2: with the export limited to editing should offer a viewer no file, but still let them copy a note', async ({
    signIn,
    baseURL,
    browserName,
  }) => {
    const [mira, emil] = [await signIn('mira'), await signIn('emil')];
    if (browserName === 'chromium') {
      await emil.grantPermissions(['clipboard-read', 'clipboard-write']);
    }
    const board = await createBoard(mira, baseURL, 'Limited');
    await writeNotes(await openBoardPage(mira, board), 'Tool wall');
    await giveRight(mira, baseURL, board, await idOf(emil), 'view');
    const limited = await mira.request.patch(`/api/boards/${board}`, {
      data: { exportRight: 'edit' },
      headers: { origin: baseURL ?? '', 'if-match': '"1"' },
    });
    expect(limited.status()).toBe(200);
    const viewer = await openPage(emil, `/boards/${board}`);
    await expect(objectOn(viewer, /Tool wall/)).toBeVisible();

    await expect(await inBoardMenu(viewer, 'Shortcuts')).toBeVisible();
    await expect(viewer.getByRole('menuitem', { name: /file/ })).toHaveCount(0);
    await viewer.keyboard.press('Escape');
    await expect(viewer.getByRole('menuitem')).toHaveCount(0);
    await clickObject(viewer, /Tool wall/);
    await viewer.keyboard.press('ControlOrMeta+c');
    const own = await openBoardPage(emil, await createBoard(emil, baseURL, 'Own'));
    await writeNotes(own, 'Mine');
    await own.keyboard.press('ControlOrMeta+v');

    await expect(objectOn(own, /Tool wall/)).toBeVisible();
  });

  test('BAR-01 AK1: with a phone should be accessible and fit', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Origin'));
    await page.setViewportSize({ width: 390, height: 760 });

    await openDialog(page);

    await expectAccessible(page);
    expect(await overflow(page)).toBe(0);
  });
}

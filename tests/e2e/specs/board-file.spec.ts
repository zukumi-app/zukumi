import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import {
  clickObject,
  inBoardMenu,
  objectOn,
  openBoardPage,
  openBoardSettings,
  statusLine,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { hold } from '../first-sentence.ts';
import { createBoard, giveRight, idOf, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { isRecord, listOf, parseJson } from '../../../scripts/json.ts';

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

interface BoardFile {
  readonly objects: Record<string, unknown>[];
}

function fileFrom(json: string): BoardFile {
  return parseJson(
    json,
    (value): value is BoardFile => isRecord(value) && listOf(isRecord)(value['objects']),
    'The board file',
  );
}

/** A board with a single picture, as Zukumi would save it. */
function fileWithPicture(): string {
  const media = randomUUID();
  const place = { x: 0, y: 0, width: 200, height: 200, order: 'V00001' };
  const look = { natural: { width: 1, height: 1 }, crop: { x: 0, y: 0, width: 1, height: 1 } };
  const props = { ...place, ...look, media, alternative: 'A red ladder' };
  const data =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  return JSON.stringify({
    ...{ format: 'zukumi-board', version: 1, name: 'Pictures', language: 'en' },
    objects: [{ id: randomUUID(), kind: 'image', props, texts: {} }],
    images: { [media]: { type: 'image/png', data } },
  });
}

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
    const settings = await openBoardSettings(second);
    await expect(settings.getByRole('switch', { name: 'Assigning' })).toBeChecked();
  });

  test('ZUS-05 AK4: with a file inserted should not say "Saved" before its objects are', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Origin'));
    await writeNotes(page, 'Repair corner', 'Tool wall');
    await openDialog(page);
    const file = await savedFile(page);
    await dialog(page).getByLabel('File from Zukumi').setInputFiles(chosen(file));
    const button = dialog(page).getByRole('button', { name: 'Insert 2 objects' });
    await expect(button).toBeVisible();
    // The very first thing people see without the dialog, however short it is.
    const first = page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const watch = new MutationObserver(() => {
            if (document.querySelector('[role=dialog]') !== null) return;
            watch.disconnect();
            resolve(document.querySelector('header')?.textContent ?? 'Saved');
          });
          watch.observe(document.body, { childList: true, subtree: true });
        }),
    );

    await button.click();

    expect(await first).not.toContain('Saved');
    await expect(objectOn(page, /Tool wall/)).toHaveCount(2);
    await expect(statusLine(page, 'Saved')).toBeVisible();
  });

  test('ZUS-05 AK4: with pictures of a file still on their way should keep the dialog open and not say "Saved"', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Slow'));
    await writeNotes(page, 'One');
    await openDialog(page);
    await dialog(page).getByLabel('File from Zukumi').setInputFiles(chosen(fileWithPicture()));
    const { promise: isLetGo, resolve: letGo } = Promise.withResolvers<undefined>();
    await page.route('**/media/**', async (route) => {
      await isLetGo;
      await route.continue();
    });

    await dialog(page).getByRole('button', { name: 'Insert 1 object' }).click();

    // The dialog hides the header from screen readers, but not from the eye.
    const header = page.locator('header').first();
    await expect(header).toContainText('Saving');
    await expect(header).not.toContainText('Saved');
    await expect(dialog(page)).toBeVisible();
    letGo(undefined);
    await expect(dialog(page)).toHaveCount(0);
    await expect(objectOn(page, /A red ladder/)).toHaveCount(1);
    await expect(statusLine(page, 'Saved')).toBeVisible();
  });

  test('SVE-07 AK3: with the pictures of a file refused should say so in the dialog and insert all of it on the next attempt', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Full'));
    await writeNotes(page, 'One');
    await openDialog(page);
    await dialog(page).getByLabel('File from Zukumi').setInputFiles(chosen(fileWithPicture()));
    const problem = { type: 'about:blank', status: 507, code: 'quota_exceeded' };
    await page.route('**/media/**', (route) =>
      route.fulfill({ status: 507, json: { ...problem, requestId: randomUUID() } }),
    );
    const button = dialog(page).getByRole('button', { name: 'Insert 1 object' });

    await button.click();

    await expect(dialog(page).getByRole('alert')).toContainText('Nothing was inserted.');
    await page.unroute('**/media/**');
    await button.click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(objectOn(page, /A red ladder/)).toHaveCount(1);
  });

  test('SVE-07 AK3: with the right to edit gone while the pictures are on their way should say so and keep the file', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = [await signIn('mira'), await signIn('emil')];
    const person = await idOf(emil);
    const board = await createBoard(mira, baseURL, 'Changing rights');
    await giveRight(mira, { baseURL, board, person, right: 'edit' });
    const page = await openBoardPage(emil, board);
    await writeNotes(page, 'One');
    await openDialog(page);
    await dialog(page).getByLabel('File from Zukumi').setInputFiles(chosen(fileWithPicture()));
    const { promise: isLetGo, resolve: letGo } = Promise.withResolvers<undefined>();
    await page.route('**/media/**', async (route) => {
      await isLetGo;
      const id = new URL(route.request().url()).pathname.split('/').at(-1);
      await route.fulfill({ status: 201, json: { id, width: 1, height: 1 } });
    });
    const button = dialog(page).getByRole('button', { name: 'Insert 1 object' });
    await button.click();
    await giveRight(mira, { baseURL, board, person, right: 'view' });
    await expect(button).toHaveCount(0);

    letGo(undefined);

    const alert = dialog(page).getByRole('alert');
    await expect(alert).toHaveText('You do not have permission to do this.');
    await giveRight(mira, { baseURL, board, person, right: 'edit' });
    await expect(button).toBeEnabled();
    await expect(
      page.getByRole('group', { name: /A red ladder/, includeHidden: true }),
    ).toHaveCount(0);
  });

  test('ZUS-05 AK4: with a part of the dialog missing at first should say so and open it on the next attempt', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    let isBroken = true;
    await mira.route('**/_nuxt/*.js', async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (isBroken && body.includes('boardFile.title')) await route.abort();
      else await route.fulfill({ response, body });
    });
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Origin'));
    await writeNotes(page, 'One');
    await (
      await inBoardMenu(page, 'Save or insert a board file …', { within: 'Export and files' })
    ).click();
    await expect(page.getByText('Part of this page could not be loaded.')).toBeVisible();

    isBroken = false;
    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(dialog(page)).toBeVisible();
  });

  test('SVE-07 AK3: with a kind nobody knows should name it and offer the rest', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Origin'));
    await writeNotes(page, 'Repair corner');
    await openDialog(page);
    const file = fileFrom(await savedFile(page));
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
    const file = fileFrom(await savedFile(page));
    const [note] = file.objects;
    file.objects.push({
      ...note,
      props: { ...(isRecord(note?.['props']) && note['props']), color: 'plaid' },
    });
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
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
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
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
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

  test('ZUG-10 AK3: with the right taken away before the file is there should close the dialog and save nothing', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Limited');
    const person = await idOf(emil);
    await giveRight(mira, { baseURL, board, person, right: 'edit' });
    const limited = await mira.request.patch(`/api/boards/${board}`, {
      data: { exportRight: 'edit' },
      headers: { origin: baseURL ?? '', 'if-match': '"1"' },
    });
    expect(limited.status()).toBe(200);
    const page = await openBoardPage(emil, board);
    await writeNotes(page, 'Repair corner');
    const files: string[] = [];
    page.on('download', (file) => files.push(file.suggestedFilename()));
    const worker = /\/files\.worker[^/]*\.js/;
    const letWorkerCome = await hold(page, worker);
    await openDialog(page);
    const asked = page.waitForRequest(worker);
    await dialog(page).getByRole('button', { name: 'Save file' }).click();
    await asked;

    await giveRight(mira, { baseURL, board, person, right: 'view' });
    await expect(dialog(page)).toHaveCount(0);
    letWorkerCome();

    // Whoever may save again gets a file, so the one before would have come by now.
    await giveRight(mira, { baseURL, board, person, right: 'edit' });
    await openDialog(page);
    await savedFile(page);
    expect(files).toHaveLength(1);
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

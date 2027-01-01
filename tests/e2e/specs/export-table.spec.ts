import { expect } from '@playwright/test';
import { openBoardPage, writeNotes } from '../board-page.ts';
import { hold } from '../first-sentence.ts';
import { createBoard, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { dialogOf, openExport, download } from '../support/export.ts';

if (needsServer) {
  test('SVE-09 AK1: with Ctrl or ⌘ and P pressed should print the chosen part without the bars', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    // The dialog of the system would stop the test, so the page only notes that it was asked for.
    await mira.addInitScript(() => {
      globalThis.print = () => {
        document.documentElement.dataset['printed'] = '';
      };
    });
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Paper'));
    await writeNotes(page, 'Holz', 'Leim');
    await page.keyboard.press('ControlOrMeta+p');
    const dialog = page.getByRole('dialog', { name: 'Print board' });
    await dialog.getByRole('radio', { name: 'Whole board' }).click();
    await expect(dialog.getByText('1 page.')).toBeVisible();

    await dialog.getByRole('button', { name: 'Print', exact: true }).click();

    await expect(page.locator('html[data-printed]')).toHaveCount(1);
    await expect(dialog).toHaveCount(0);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.print-sheets img')).toBeVisible();
    await expect(page.getByRole('banner')).toBeHidden();
  });

  test('SVE-09 AK1: with the menu of the browser should print a hint instead of the bars', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Hint'));

    await page.emulateMedia({ media: 'print' });

    await expect(page.getByText('To print, open “More” on the board')).toBeVisible();
    await expect(page.getByRole('banner')).toBeHidden();
  });

  test('SVE-07 AK1: with a note that looks like a formula should save a table that runs nothing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Table'));
    await writeNotes(page, '=1+1', 'Holz');
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Table (CSV)' }).click();

    const { file, bytes } = await download(page);

    expect(file.suggestedFilename()).toBe('Table.csv');
    const lines = bytes.toString().split('\r\n');
    expect(lines[0]).toBe(
      '\uFEFF"Kind","Text","Description","Frame","Colour","Labels","Votes","Assigned to","Due","Done"',
    );
    expect(lines[1]).toContain(`"Note","'=1+1"`);
    expect(lines[2]).toContain('"Note","Holz"');
  });

  test('SVE-07 AK1: with only a table selected should save its rows and columns, and run nothing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Table'));
    await writeNotes(page, 'Holz');
    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    for (const text of ['Name', 'Cost', 'Due', 'Paint', '=1+1']) {
      await page.keyboard.type(text);
      await page.keyboard.press('Tab');
    }
    await page.keyboard.press('Escape');
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Table (CSV)' }).click();
    await dialogOf(page).getByRole('radio', { name: 'Selection, 1 object' }).click();
    await expect(dialogOf(page).getByText('rows and columns of the selected table')).toBeVisible();

    const { bytes } = await download(page);

    expect(bytes.toString().split('\r\n')).toEqual([
      '\uFEFF"Name","Cost","Due"',
      `"Paint","'=1+1",""`,
      '"","",""',
      '',
    ]);
  });

  test('ZUG-10 AK3: with the access taken away before the file is there should save nothing and say so', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Ending', aylin);
    const page = await openBoardPage(aylin, board);
    await writeNotes(page, 'Holz');
    const files: string[] = [];
    page.on('download', (file) => files.push(file.suggestedFilename()));
    const letWorkerCome = await hold(page, /\/drawing\.worker[^/]*\.js/);
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Drawing (SVG)' }).click();
    const asked = page.waitForRequest(/\/drawing\.worker[^/]*\.js/);
    await dialogOf(page).getByRole('button', { name: 'Download' }).click();
    await asked;

    await mira.request.delete(`/api/boards/${board}/access/${await idOf(aylin)}`, {
      headers: { origin: baseURL ?? '' },
    });
    await expect(page.getByText('You no longer have access to this board.')).toBeVisible();
    letWorkerCome();

    await expect(page.getByText('Exporting is not allowed here.')).toBeVisible();
    expect(files).toEqual([]);
  });

  test('WRK-12 AK1: with a workshop to finish should show the result, keep it and end the workshop', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Result');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Holz');
    const started = await mira.request.put(`/api/boards/${board}/workshop/timer`, {
      data: { durationMs: 300_000 },
      headers: { origin: baseURL ?? '' },
    });
    expect(started.status()).toBe(200);
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Finish workshop' }).click();
    const dialog = page.getByRole('dialog', { name: 'Finish workshop' });
    const saved = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Document (PDF)' }).click();
    expect((await saved).suggestedFilename()).toBe('Result.pdf');

    await dialog.getByRole('button', { name: 'Finish workshop' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Workshop' })).toHaveCount(0);
    const versions = await mira.request.get(`/api/boards/${board}/versions`);
    expect(await versions.json()).toMatchObject({
      items: [{ kind: 'named', name: 'Workshop finished' }],
    });
  });

  for (const [button, name] of [
    ['Picture (PNG)', 'Result.png'],
    ['Table (CSV)', 'Result.csv'],
  ] as const) {
    test(`WRK-12 AK1: with "${button}" chosen at the end of a workshop should save ${name}`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Result');
      const page = await openBoardPage(mira, board);
      await writeNotes(page, 'Holz');
      const started = await mira.request.put(`/api/boards/${board}/workshop/timer`, {
        data: { durationMs: 300_000 },
        headers: { origin: baseURL ?? '' },
      });
      expect(started.status()).toBe(200);
      await page.getByRole('button', { name: 'Workshop', exact: true }).click();
      await page.getByRole('button', { name: 'Finish workshop' }).click();
      const dialog = page.getByRole('dialog', { name: 'Finish workshop' });
      const saved = page.waitForEvent('download');

      await dialog.getByRole('button', { name: button }).click();

      expect((await saved).suggestedFilename()).toBe(name);
    });
  }
}

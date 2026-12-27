import { readFile } from 'node:fs/promises';
import { expect, type Download, type Page } from '@playwright/test';
import {
  chooseWithin,
  clickObject,
  drawFrame,
  inBoardMenu,
  leaveFirstNote,
  objectOn,
  openBoardPage,
  settledCenterOf,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Export board' });
const pickerOf = (page: Page) => page.getByRole('dialog', { name: 'Draw an area' });

/** Waits for the preview, because only then there is something to save. */
async function openExport(page: Page): Promise<void> {
  await (await inBoardMenu(page, 'Export …', { within: 'Export and files' })).click();
  await expect(dialogOf(page).getByRole('img', { name: 'Preview of the export' })).toBeVisible();
}

async function download(page: Page): Promise<{ file: Download; bytes: Buffer }> {
  const saved = page.waitForEvent('download');
  await dialogOf(page).getByRole('button', { name: 'Download' }).click();
  const file = await saved;
  return { file, bytes: await readFile(await file.path()) };
}

/** Leads from the dialog to the surface on which people draw. */
async function openPicker(page: Page): Promise<void> {
  await openExport(page);
  await dialogOf(page).getByRole('radio', { name: 'Draw an area' }).click();
  await dialogOf(page).getByRole('button', { name: 'Draw an area' }).click();
  await expect(pickerOf(page)).toBeFocused();
}

/** Puts notes on the board from a file, so far apart that nobody could read them on one page. */
async function insertNotes(page: Page, ...texts: string[]): Promise<void> {
  const apart = 12_000;
  const objects = texts.map((text, index) => ({
    id: crypto.randomUUID(),
    kind: 'note',
    props: {
      x: index * apart,
      y: 0,
      order: `V0000${String(index)}`,
      format: 'normal',
      scale: 1,
      color: 'straw',
    },
    texts: {
      text: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    },
  }));
  const file = {
    format: 'zukumi-board',
    version: 1,
    name: 'Notes',
    language: 'en',
    objects,
    images: {},
  };
  await (
    await inBoardMenu(page, 'Save or insert a board file …', { within: 'Export and files' })
  ).click();
  await page.getByLabel('File from Zukumi').setInputFiles({
    name: 'board.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await page.getByRole('button', { name: `Insert ${String(texts.length)} objects` }).click();
  await expect(page.getByRole('dialog', { name: 'Board as a file' })).toHaveCount(0);
}

/** Width and height as the header of the file has them. */
const sizeOf = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

if (needsServer) {
  test('SVE-05 AK1: with a board should save a picture in the chosen size', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Plan: Halle 3'));
    await writeNotes(page, 'Holz', 'Leim');
    // The last note is still selected, but the menu of the board means the board.
    await openExport(page);
    await expect(dialogOf(page).getByRole('radio', { name: 'Whole board' })).toBeChecked();
    await dialogOf(page).getByRole('radio', { name: 'Picture (PNG)' }).click();
    await dialogOf(page).getByRole('combobox', { name: 'Size' }).click();
    await page.getByRole('option', { name: /^1×/ }).click();

    const { file, bytes } = await download(page);

    expect(file.suggestedFilename()).toBe('Plan Halle 3.png');
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');
    // Two notes of 200, 20 apart, with 24 around them.
    expect(sizeOf(bytes)).toEqual({ width: 468, height: 248 });
    await expect(dialogOf(page)).toHaveCount(0);
  });

  test('SVE-05 AK1: with a selected note should offer the selection and save only that', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Selection'));
    await writeNotes(page, 'Holz', 'Leim');
    await clickObject(page, 'Note, Straw: Holz');
    await page.keyboard.press('Shift+F10');
    await chooseWithin(page, 'More', 'Export …');
    await expect(dialogOf(page).getByRole('img', { name: 'Preview of the export' })).toBeVisible();
    await expect(dialogOf(page).getByRole('radio', { name: 'Selection, 1 object' })).toBeChecked();
    await dialogOf(page).getByRole('radio', { name: 'Drawing (SVG)' }).click();

    const { bytes } = await download(page);

    const svg = bytes.toString();
    expect(svg).toContain('>Holz</text>');
    expect(svg).not.toContain('Leim');
    expect(svg).toContain('src:url(data:font/woff2;base64,');
  });

  test('SVE-06 AK2, SPR-03 AK3: with a board in English should save a document that names this language', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Document'));
    await writeNotes(page, 'Holz');
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Document (PDF)' }).click();

    const { file, bytes } = await download(page);

    expect(file.suggestedFilename()).toBe('Document.pdf');
    expect(bytes.toString('latin1')).toMatch(/^%PDF-1\.7[\s\S]*\/Lang \(en\)[\s\S]*%%EOF\n$/);
  });

  test('SVE-05 AK5: with Ctrl or ⌘ and S pressed while writing should offer the last choice', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Again'));
    await writeNotes(page, 'Holz');
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Table (CSV)' }).click();
    await download(page);
    await clickObject(page, 'Note, Straw: Holz');
    await page.keyboard.type(' und Leim');

    await page.keyboard.press('ControlOrMeta+s');

    await expect(dialogOf(page).getByRole('radio', { name: 'Table (CSV)' })).toBeChecked();
    const saved = page.waitForEvent('download');
    // Nothing but the key and Enter, whether the preview is there already or not.
    await page.keyboard.press('Enter');
    expect(await readFile(await (await saved).path(), 'utf8')).toContain('"Note","Holz und Leim"');
  });

  test('SVE-05 AK4: with an area drawn should save exactly that part', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Area'));
    await writeNotes(page, 'Holz');
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Picture (PNG)' }).click();
    await dialogOf(page).getByRole('combobox', { name: 'Size' }).click();
    await page.getByRole('option', { name: /^1×/ }).click();
    await dialogOf(page).getByRole('radio', { name: 'Draw an area' }).click();
    await dialogOf(page).getByRole('button', { name: 'Draw an area' }).click();
    const surface = pickerOf(page);
    await expect(surface).toBeFocused();
    const { x, y } = await settledCenterOf(objectOn(page, 'Note, Straw: Holz'));
    await page.mouse.move(x - 60, y - 40);
    await page.mouse.down();
    await page.mouse.move(x, y);
    await page.mouse.move(x + 60, y + 40);
    await page.mouse.up();
    await expect(surface.getByText('120 by 80')).toBeVisible();
    const saved = page.waitForEvent('download');

    await page.keyboard.press('Enter');

    const bytes = await readFile(await (await saved).path());
    expect(sizeOf(bytes)).toEqual({ width: 120, height: 80 });
    await expect(dialogOf(page)).toHaveCount(0);
  });

  test('SVE-05 AK4: with the keyboard only should draw, change and give up an area', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'By key'));
    await writeNotes(page, 'Holz');
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Draw an area' }).click();
    await dialogOf(page).getByRole('button', { name: 'Draw an area' }).press('Enter');
    await expect(pickerOf(page)).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press('Enter');
    const size = pickerOf(page).getByText(/^\d+ by \d+$/);
    const before = await size.textContent();

    await page.keyboard.press('Shift+ArrowRight');

    await expect(size).not.toHaveText(before ?? '');
    await page.keyboard.press('Escape');
    await expect(dialogOf(page).getByRole('radio', { name: 'Draw an area' })).toBeChecked();
  });

  test('SVE-05 AK5: with Ctrl or ⌘ and S pressed anywhere on the board should never save the page', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Never'));
    await expect(writingField(page)).toBeFocused();
    // Heard after the page, so it tells whether the browser would still act.
    await page.evaluate(() => {
      globalThis.addEventListener('keydown', ({ key, defaultPrevented }) => {
        const { dataset } = document.documentElement;
        if (key === 's') dataset.stopped = [dataset.stopped ?? [], defaultPrevented].flat().join();
      });
    });

    await page.keyboard.press('ControlOrMeta+s');
    await expect(dialogOf(page)).toBeVisible();
    await page.keyboard.press('ControlOrMeta+s');
    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+s');

    await expect(page.locator('html')).toHaveAttribute('data-stopped', 'true,true,true');
  });

  test('SVE-05 AK4: with two taps and a handle pulled should draw an area without dragging it open', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Taps'));
    await writeNotes(page, 'Holz');
    const { x, y } = await settledCenterOf(objectOn(page, 'Note, Straw: Holz'));
    await openPicker(page);

    await page.mouse.click(x - 60, y - 40);
    await page.mouse.click(x + 60, y + 40);
    await expect(pickerOf(page).getByText('120 by 80')).toBeVisible();
    await page.mouse.move(x + 60, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y, { steps: 2 });
    await page.mouse.move(x + 100, y, { steps: 2 });
    await page.mouse.up();

    await expect(pickerOf(page).getByText('160 by 80')).toBeVisible();
  });

  test('SVE-05 AK4: with an arrow key should move the area and keep its size', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Move'));
    await writeNotes(page, 'Holz');
    await openPicker(page);
    await page.keyboard.press('Enter');
    const box = pickerOf(page).locator('.box');
    const before = await box.boundingBox();

    await page.keyboard.press('ArrowLeft');

    await expect
      .poll(async () => box.boundingBox())
      .toEqual({ ...before, x: (before?.x ?? 0) - 10 });
  });

  test('SVE-05 AK4: with two frames as drawings should save a file for each', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Frames'));
    await leaveFirstNote(page);
    await drawFrame(page, 200, 200, 'Halle');
    await drawFrame(page, 700, 200, 'Hof');
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Drawing (SVG)' }).click();
    await dialogOf(page).getByRole('radio', { name: 'Frames' }).click();
    const names: string[] = [];
    page.on('download', (file) => names.push(file.suggestedFilename()));
    await expect(dialogOf(page).getByText('Every frame becomes a file of its own.')).toBeVisible();

    await dialogOf(page).getByRole('button', { name: 'Download' }).click();

    await expect.poll(() => names).toEqual(['Frames Halle.svg', 'Frames Hof.svg']);
  });

  test('SVE-05 AK2: with a board too large for a page should recommend its frames', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Large'));
    await leaveFirstNote(page);
    await drawFrame(page, 200, 200, 'Halle');
    await insertNotes(page, 'Holz', 'Leim');
    await openExport(page);

    await dialogOf(page).getByRole('radio', { name: 'Whole board' }).click();

    const advice = dialogOf(page).getByText(/the smallest text is only [\d.]+ points high/);
    await expect(advice).toContainText('Export the frames instead of the whole board.');
    await dialogOf(page).getByRole('radio', { name: 'Frames' }).click();
    await expect(advice).toHaveCount(0);
  });

  for (const isRaised of [true, false]) {
    test(`NOT-14 AK5: with 3D notes ${isRaised ? 'chosen' : 'left out'} should draw them so in the file`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Paper'));
      await writeNotes(page, 'Holz');
      await openExport(page);
      await dialogOf(page).getByRole('radio', { name: 'Drawing (SVG)' }).click();
      await dialogOf(page).getByRole('checkbox', { name: '3D notes' }).setChecked(isRaised);

      const { bytes } = await download(page);

      // Only raised notes throw a soft shadow.
      expect(bytes.toString().includes('<feGaussianBlur')).toBe(isRaised);
    });
  }

  test('WRK-07 AK5: with a vote that has ended should write the result into the table', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Vote');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Holz', 'Leim');
    const started = await mira.request.post(`/api/boards/${board}/votes`, {
      data: {
        question: 'What comes first?',
        perPerson: 3,
        perObject: 1,
        guestsMayVote: false,
        frame: null,
        durationMs: null,
        endsAt: null,
      },
      headers: { origin: baseURL ?? '' },
    });
    expect(started.status()).toBe(201);
    const bar = page.getByRole('region', { name: 'Vote', exact: true });
    await expect(bar).toBeVisible();
    await clickObject(page, 'Note, Straw: Leim');
    await page
      .getByRole('toolbar', { name: 'Vote' })
      .getByRole('button', { name: 'Give a vote' })
      .click();
    await bar.getByRole('button', { name: 'End vote' }).click();
    await expect(bar.getByRole('button', { name: 'End vote' })).toHaveCount(0);
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Table (CSV)' }).click();

    const { bytes } = await download(page);

    const rows = bytes
      .toString()
      .split('\r\n')
      .map((line) => line.split(','));
    // Text is the second column, the votes are the seventh.
    expect(rows.slice(1, 3).map((row) => [row[1], row[6]])).toEqual([
      ['"Holz"', '""'],
      ['"Leim"', '"1"'],
    ]);
  });

  test('SVE-06 AK1: with one of two frames chosen should save a document with one page', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Frames'));
    await leaveFirstNote(page);
    await drawFrame(page, 200, 200, 'Halle');
    await drawFrame(page, 700, 200, 'Hof');
    await openExport(page);
    await expect(dialogOf(page).getByRole('checkbox', { name: 'All frames' })).toBeChecked();
    await dialogOf(page).getByRole('checkbox', { name: 'Halle' }).click();

    const { file, bytes } = await download(page);

    expect(file.suggestedFilename()).toBe('Frames Hof.pdf');
    expect(bytes.toString('latin1')).toContain('/Count 1');
  });

  test('SVE-09 AK1: with Ctrl or ⌘ and P pressed should print the chosen part without the bars', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    // The dialog of the system would stop the test, so the page only notes that it was asked for.
    await mira.addInitScript(() => {
      globalThis.print = () => {
        document.documentElement.dataset.printed = '';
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

  test('ZUG-11 AK2: with the export limited to editing should not offer it to a viewer', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const emil = await signIn('emil');
    const board = await createBoard(mira, baseURL, 'Limited');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Holz');
    await giveRight(mira, baseURL, board, await idOf(emil), 'view');
    await openExport(page);
    await expect(dialogOf(page)).toContainText('Everybody with access');
    await dialogOf(page).getByRole('button', { name: 'Board settings' }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await selectOption(page, 'Who may export', 'Only people who may edit');
    const settings = page.getByRole('dialog', { name: 'Board settings' });
    await expect(settings.getByRole('combobox', { name: 'Who may export' })).toHaveText(
      'Only people who may edit',
    );

    const viewer = await emil.newPage();
    await viewer.goto(`/boards/${board}`);

    await expect(viewer.getByRole('banner').getByText('Limited')).toBeVisible();
    await expect(await inBoardMenu(viewer, 'Shortcuts')).toBeVisible();
    await expect(viewer.getByRole('menuitem', { name: /^Export/ })).toHaveCount(0);
    await viewer.keyboard.press('Escape');
    // An open menu keeps the keys to itself.
    await expect(viewer.getByRole('menuitem')).toHaveCount(0);
    await viewer.keyboard.press('ControlOrMeta+s');
    await expect(
      viewer.getByText('The board saves itself. Exporting is not allowed here.'),
    ).toBeVisible();
    await expect(dialogOf(viewer)).toHaveCount(0);
  });

  test('SVE-05 AK2: with a narrow page should keep the button in view', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Narrow'));
    await writeNotes(page, 'Holz');
    await page.setViewportSize({ width: 390, height: 780 });

    await openExport(page);

    await expect(dialogOf(page).getByRole('img', { name: 'Preview of the export' })).toBeVisible();

    await expect(dialogOf(page).getByRole('button', { name: 'Download' })).toBeInViewport();
    expect(await overflow(page)).toBe(0);
    await expectAccessible(page);
  });

  test('BAR-06 AK3: with 400 % zoom should choose a format and save the file', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    // What a page 1280 px wide has left when the browser enlarges it.
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'Holz');

    await openExport(page);

    await expect(dialogOf(page)).toBeInViewport({ ratio: 1 });
    await expect(dialogOf(page).getByRole('button', { name: 'Download' })).toBeInViewport({
      ratio: 1,
    });
    expect(await overflow(page)).toBe(0);
    await dialogOf(page).getByRole('radio', { name: 'Picture (PNG)' }).click();
    const { file, bytes } = await download(page);
    expect(file.suggestedFilename()).toBe('Enlarged.png');
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  });
}

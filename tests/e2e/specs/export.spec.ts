import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import {
  chooseWithin,
  clickObject,
  drawFrame,
  inBoardMenu,
  leaveFirstNote,
  openBoardPage,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { numberIn } from '../answers.ts';
import { hold } from '../first-sentence.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { dialogOf, openExport, download, insertNotes, sizeOf } from '../support/export.ts';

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

  test('SVE-05 AK2: with a file that takes long should let the person go on and save it then', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Shed'));
    await writeNotes(page, 'Bring the ladder');
    const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
    await page.route('**/people', async (route) => {
      await isWanted;
      await route.continue();
    });
    await page.keyboard.press('Escape');
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Table (CSV)' }).click();
    const saved = page.waitForEvent('download');

    await dialogOf(page).getByRole('button', { name: 'Download' }).click();

    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.getByText('Creating the file')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    letCome(undefined);
    expect((await saved).suggestedFilename()).toBe('Shed.csv');
    await expect(page.getByText('The file has been created.')).toBeVisible();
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
        if (key === 's')
          dataset['stopped'] = [dataset['stopped'] ?? [], defaultPrevented].flat().join();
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

  test('SVE-05 AK4: with two frames as drawings should save a file for each', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Frames'));
    await leaveFirstNote(page);
    await drawFrame(page, { x: 200, y: 200, title: 'Halle' });
    await drawFrame(page, { x: 700, y: 200, title: 'Hof' });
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
    await drawFrame(page, { x: 200, y: 200, title: 'Halle' });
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
    await drawFrame(page, { x: 200, y: 200, title: 'Halle' });
    await drawFrame(page, { x: 700, y: 200, title: 'Hof' });
    await openExport(page);
    await expect(dialogOf(page).getByRole('checkbox', { name: 'All frames' })).toBeChecked();
    await dialogOf(page).getByRole('checkbox', { name: 'Halle' }).click();

    const { file, bytes } = await download(page);

    expect(file.suggestedFilename()).toBe('Frames Hof.pdf');
    expect(bytes.toString('latin1')).toContain('/Count 1');
  });

  test('ZUG-11 AK2: with the export limited to editing should not offer it to a viewer', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const emil = await signIn('emil');
    const board = await createBoard(mira, baseURL, 'Limited');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Holz');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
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

  test('ZUG-11 AK2: with the right taken away before the file is there should save nothing and say so', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Withdrawn');
    await writeNotes(await openBoardPage(mira, board), 'Holz');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    const viewer = await emil.newPage();
    await viewer.goto(`/boards/${board}`);
    await expect(viewer.getByRole('banner').getByText('Withdrawn')).toBeVisible();
    const files: string[] = [];
    viewer.on('download', (file) => files.push(file.suggestedFilename()));
    const letPeopleCome = await hold(viewer, '**/people');
    await openExport(viewer);
    await dialogOf(viewer).getByRole('radio', { name: 'Table (CSV)' }).click();
    await dialogOf(viewer).getByRole('button', { name: 'Download' }).click();
    await expect(viewer.getByText('Creating the file')).toBeVisible();

    const details = await mira.request.get(`/api/boards/${board}`);
    const limited = await mira.request.patch(`/api/boards/${board}`, {
      data: { exportRight: 'edit' },
      headers: {
        origin: baseURL ?? '',
        'if-match': `"${String(await numberIn(details, 'version'))}"`,
      },
    });
    expect(limited.ok()).toBe(true);
    await expect(await inBoardMenu(viewer, 'Shortcuts')).toBeVisible();
    await expect(viewer.getByRole('menuitem', { name: /^Export/ })).toHaveCount(0);
    await viewer.keyboard.press('Escape');
    letPeopleCome();

    await expect(viewer.getByText('Exporting is not allowed here.')).toBeVisible();
    expect(files).toEqual([]);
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

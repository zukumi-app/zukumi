import { expect } from '@playwright/test';
import { inBoardMenu, openBoardPage, writeNotes } from '../board-page.ts';
import { exportPart, holdEnginePartsBack } from '../engine-parts.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { dialogOf, download } from '../support/export.ts';

if (needsServer) {
  test('SVE-05 AK2: with the download confirmed before the preview should save once it is there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const { release } = await holdEnginePartsBack(mira, exportPart);
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Early'));
    await writeNotes(page, 'Holz');
    await (await inBoardMenu(page, 'Export …', { within: 'Export and files' })).click();
    await dialogOf(page).getByRole('button', { name: 'Download' }).press('Enter');
    const saved = page.waitForEvent('download');

    await release();

    expect((await saved).suggestedFilename()).toBe('Early.pdf');
    await expect(dialogOf(page)).toHaveCount(0);
  });

  test('SVE-05 AK2: with another choice after an early confirmation should save only when confirmed again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const { release } = await holdEnginePartsBack(mira, exportPart);
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Changed'));
    await writeNotes(page, 'Holz', 'Leim');
    const files: string[] = [];
    page.on('download', (file) => files.push(file.suggestedFilename()));
    await (await inBoardMenu(page, 'Export …', { within: 'Export and files' })).click();
    await dialogOf(page).getByRole('button', { name: 'Download' }).press('Enter');
    await dialogOf(page).getByRole('radio', { name: 'Drawing (SVG)' }).click();

    await release();

    await expect(dialogOf(page).getByRole('img', { name: 'Preview of the export' })).toBeVisible();
    await dialogOf(page).getByRole('radio', { name: 'Selection, 1 object' }).click();
    const { bytes } = await download(page);
    expect(bytes.toString()).toContain('>Leim</text>');
    expect(bytes.toString()).not.toContain('>Holz</text>');
    expect(files).toEqual(['Changed.svg']);
  });
}

import { readFile } from 'node:fs/promises';
import { expect, type Download, type Page, type Locator } from '@playwright/test';
import { inBoardMenu } from '../board-page.ts';

export const dialogOf = (page: Page): Locator => page.getByRole('dialog', { name: 'Export board' });

export const pickerOf = (page: Page): Locator => page.getByRole('dialog', { name: 'Draw an area' });

/** Waits for the preview, because only then there is something to save. */
export async function openExport(page: Page): Promise<void> {
  await (await inBoardMenu(page, 'Export …', { within: 'Export and files' })).click();
  await expect(dialogOf(page).getByRole('img', { name: 'Preview of the export' })).toBeVisible();
}

export async function download(page: Page): Promise<{ file: Download; bytes: Buffer }> {
  const saved = page.waitForEvent('download');
  await dialogOf(page).getByRole('button', { name: 'Download' }).click();
  const file = await saved;
  return { file, bytes: await readFile(await file.path()) };
}

/** Leads from the dialog to the surface on which people draw. */
export async function openPicker(page: Page): Promise<void> {
  await openExport(page);
  await dialogOf(page).getByRole('radio', { name: 'Draw an area' }).click();
  await dialogOf(page).getByRole('button', { name: 'Draw an area' }).click();
  await expect(pickerOf(page)).toBeFocused();
}

/** Puts notes on the board from a file, so far apart that nobody could read them on one page. */
export async function insertNotes(page: Page, ...texts: string[]): Promise<void> {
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
  await insertObjects(page, objects);
}

/** Puts objects on the board from a file. */
export async function insertObjects(
  page: Page,
  objects: readonly object[],
  images: Readonly<Record<string, object>> = {},
): Promise<void> {
  const file = {
    format: 'zukumi-board',
    version: 1,
    name: 'Objects',
    language: 'en',
    objects,
    images,
  };
  await (
    await inBoardMenu(page, 'Save or insert a board file …', { within: 'Export and files' })
  ).click();
  await page.getByLabel('File from Zukumi').setInputFiles({
    name: 'board.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  const named = objects.length === 1 ? 'object' : 'objects';
  await page.getByRole('button', { name: `Insert ${String(objects.length)} ${named}` }).click();
  await expect(page.getByRole('dialog', { name: 'Board as a file' })).toHaveCount(0);
}

/** The names of all parts of a PNG up to the end of the file. */
export function partsOf(png: Buffer): string[] {
  const names: string[] = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) {
    names.push(png.toString('latin1', at + 4, at + 8));
  }
  return names;
}

/** Width and height as the header of the file has them. */
export const sizeOf = (png: Buffer): { width: number; height: number } => ({
  width: png.readUInt32BE(16),
  height: png.readUInt32BE(20),
});

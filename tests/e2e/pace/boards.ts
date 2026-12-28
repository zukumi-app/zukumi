import { expect, type BrowserContext, type Page } from '@playwright/test';
import { referenceBoard } from '../../../packages/engine/dev/reference.ts';
import { sampleObject, testId } from '../../../packages/engine/dev/sample.ts';
import { writeBoardFile, type FileImage } from '../../../packages/model/src/board-file.ts';
import type { BoardObject } from '../../../packages/model/src/objects.ts';
import { orderBetween } from '../../../packages/model/src/order.ts';
import { inBoardMenu, openBoardPage, statusLine } from '../board-page.ts';
import { createBoard } from '../real-server.ts';
import { answerOf, objectsIn } from '../answers.ts';
import { isRecord } from '../../../scripts/json.ts';

const pictures = 40;

/** From bottom to top. */
function orders(count: number): string[] {
  const found: string[] = [];
  while (found.length < count) found.push(orderBetween(found.at(-1) ?? null, null));
  return found;
}

/** A picture without anything in it that could be packed well, like a photo of a wall of notes. */
export async function photo(page: Page, width: number, height: number): Promise<Buffer> {
  const data = await page.evaluate(
    async ([x, y]) => {
      const canvas = new OffscreenCanvas(x, y);
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('No canvas');
      const grain = context.createImageData(x, y);
      for (let start = 0; start < grain.data.length; start += 65_536) {
        crypto.getRandomValues(grain.data.subarray(start, start + 65_536));
      }
      for (let index = 3; index < grain.data.length; index += 4) grain.data[index] = 255;
      context.putImageData(grain, 0, 0);
      const file = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.5 });
      const reader = new FileReader();
      await new Promise((resolve) => {
        reader.addEventListener('load', resolve);
        reader.readAsDataURL(file);
      });
      return typeof reader.result === 'string' ? (reader.result.split(',')[1] ?? '') : '';
    },
    [width, height] as const,
  );
  return Buffer.from(data, 'base64');
}

async function fill(
  page: Page,
  objects: readonly BoardObject[],
  images: Readonly<Record<string, FileImage>> = {},
): Promise<void> {
  const file = writeBoardFile({ name: 'Filled', language: 'en', objects, images });
  await (
    await inBoardMenu(page, 'Save or insert a board file …', { within: 'Export and files' })
  ).click();
  await page.getByLabel('File from Zukumi').setInputFiles({
    name: 'board.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await page.getByRole('button', { name: /^Insert .* objects?$/ }).click({ timeout: 60_000 });
  const dialog = page.getByRole('dialog', { name: 'Board as a file' });
  await expect(dialog).toHaveCount(0, { timeout: 120_000 });
  // The line says so before the first change has left the page as well.
  const board = new URL(page.url()).pathname.split('/').at(-1) ?? '';
  const stored = async (): Promise<number> => {
    const response = await page.request.get(`/api/boards/${board}/document`);
    return (await objectsIn(response)).length;
  };
  await expect.poll(stored, { timeout: 180_000 }).toBeGreaterThanOrEqual(objects.length);
  await expect(statusLine(page, 'Saved')).toBeVisible({ timeout: 120_000 });
}

export interface Boards {
  readonly small: string;
  readonly large: string;
  readonly pictured: string;
}

/** Boards of this run. Answers with the small one, on which a guest may join. */
export async function prepareBoards(
  person: BrowserContext,
  origin: string,
  names: Boards,
): Promise<string> {
  const board = await createBoard(person, origin, names.small);
  const small = await openBoardPage(person, board);
  const notes = ['Bring the ladder', 'Who has the keys?', 'Tables and benches'];
  const layers = orders(notes.length);
  const place = (index: number) => ({ x: index * 260, y: 0, order: layers[index] });
  await fill(
    small,
    notes.map((text, index) => sampleObject(index + 1, 'note', place(index), text)),
  );
  await small.close();

  const large = await openBoardPage(person, await createBoard(person, origin, names.large));
  await fill(
    large,
    referenceBoard(5000).filter(({ kind }) => kind !== 'image'),
  );
  await large.close();

  const pictured = await openBoardPage(person, await createBoard(person, origin, names.pictured));
  const images: Record<string, FileImage> = {};
  const shown: BoardObject[] = [];
  const stacked = orders(pictures);
  for (let index = 0; index < pictures; index += 1) {
    const media = testId(10_000 + index);
    const data = (await photo(pictured, 1600, 1000)).toString('base64');
    images[media] = { type: 'image/jpeg', data };
    const look = { natural: { width: 1600, height: 1000 }, width: 320, height: 200 };
    const spot = { x: (index % 8) * 340, y: Math.floor(index / 8) * 220 };
    shown.push(
      sampleObject(index + 1, 'image', { ...spot, ...look, order: stacked[index], media }, ''),
    );
  }
  await fill(pictured, shown, images);
  await pictured.close();
  return board;
}

/** So many that the overview is as long as after a year of use. */
export async function fillOverview(
  person: BrowserContext,
  origin: string,
  count: number,
): Promise<void> {
  const { items } = await answerOf(await person.request.get('/api/boards'), isRecord);
  if (!Array.isArray(items)) throw new Error('There is no list of boards');
  for (let number = items.length; number < count; number += 1) {
    await createBoard(person, origin, `Archive ${String(number)}`);
  }
}

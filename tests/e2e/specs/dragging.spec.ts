import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  expectAt,
  objectOn,
  openBoardPage,
  showBoard,
  statusLine,
  writeNotes,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { messageIn } from '../answers.ts';

/** Counts the changes a page sends to be saved. Has to begin before the board opens. */
function savedChanges(page: Page): { count: () => number } {
  let count = 0;
  page.on('websocket', (socket) => {
    socket.on('framesent', ({ payload }) => {
      const { type, transactions } = messageIn(payload);
      if (type === 'transactions' && Array.isArray(transactions)) count += transactions.length;
    });
  });
  return { count: () => count };
}

/** Upper left corner of the largest coloured area, which is the only note above the toolbar. */
async function drawnNote(page: Page): Promise<{ x: number; y: number }> {
  const clip = { x: 0, y: 60, width: 1280, height: 540 };
  const picture = (await page.screenshot({ clip, scale: 'css' })).toString('base64');
  return page.evaluate(
    async ([png, offset]) => {
      const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
      if (context === null) throw new Error('No canvas to read the picture with');
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      const isPaper = (x: number, y: number) => {
        const [, green = 0, blue = 255] = data.subarray((y * image.width + x) * 4);
        return green - blue > 40;
      };
      const columns = Array.from({ length: image.width }, (_, x) => x);
      const rows = Array.from({ length: image.height }, (_, y) => y);
      // Half the size of a note, so that names and pointers do not count.
      const x = columns.find((column) => rows.filter((row) => isPaper(column, row)).length > 100);
      const y = rows.find((row) => columns.filter((column) => isPaper(column, row)).length > 100);
      return { x: x ?? Number.NaN, y: (y ?? Number.NaN) + offset };
    },
    [picture, clip.y] as const,
  );
}

if (needsServer) {
  test('ZFL-05 AK2: with a note being dragged should show it under the pointer to everyone and save nothing yet', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Together', aylin);
    await writeNotes(await openBoardPage(mira, board), 'One');
    const page = await mira.newPage();
    const saved = savedChanges(page);
    await showBoard(page, board);
    const other = await openBoardPage(aylin, board);
    await expect(objectOn(other, 'Note, Straw: One')).toBeVisible();
    const before = await drawnNote(other);
    const start = await centerOf(objectOn(page, 'Note, Straw: One'));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();

    await page.mouse.move(start.x + 150, start.y + 40, { steps: 10 });

    await expect(async () => {
      const now = await drawnNote(other);
      expect(Math.abs(now.x - before.x - 150)).toBeLessThanOrEqual(1);
      expect(Math.abs(now.y - before.y - 40)).toBeLessThanOrEqual(1);
    }).toPass({ timeout: 5_000 });
    expect(saved.count()).toBe(0);
  });

  test('ZFL-05 AK2: with a dragged note let go should save its last place only', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Together', aylin);
    await writeNotes(await openBoardPage(mira, board), 'One');
    const page = await mira.newPage();
    const saved = savedChanges(page);
    await showBoard(page, board);
    const other = await openBoardPage(aylin, board);
    const seen = objectOn(other, 'Note, Straw: One');
    await expect(seen).toBeVisible();
    const seenStart = await centerOf(seen);
    const start = await centerOf(objectOn(page, 'Note, Straw: One'));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 150, start.y + 40, { steps: 10 });

    await page.mouse.up();

    await expectAt(seen, seenStart.x + 150, seenStart.y + 40);
    await expect(statusLine(page, 'Saved')).toBeVisible();
    expect(saved.count()).toBe(1);
  });
}

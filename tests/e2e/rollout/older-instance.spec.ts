import { expect, type Page } from '@playwright/test';
import {
  clickObject,
  leaveFirstNote,
  objectOn,
  showBoard,
  statusLine,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { rollBack } from './next-version.ts';
import { forgetRefusals, watchRefusals, whileReplaced } from './while-replaced.ts';

test.use(whileReplaced);

/** Counts how often a server has refused a message and how often the page has connected. */
function watchConnections(page: Page): { refusals: number; connections: number } {
  const seen = { refusals: 0, connections: 0 };
  page.on('websocket', (socket) => {
    seen.connections += 1;
    socket.on('framereceived', ({ payload }) => {
      if (payload.toString().includes('"invalid_message"')) seen.refusals += 1;
    });
  });
  return seen;
}

async function writeAt(page: Page, tool: 'n' | 't', x: number, text: string): Promise<void> {
  await page.keyboard.press(tool);
  await page.mouse.click(x, 300);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

test('ZUS-06 AK1: with a change older instances refuse should keep it and all after it until a newer one answers', async ({
  signIn,
  baseURL,
  watched,
}) => {
  const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
  const board = await createBoard(mira, baseURL, 'Older instance', aylin);
  const page = await mira.newPage();
  const seen = watchConnections(page);
  await showBoard(page, board);
  const refused = watchRefusals(page, board);
  await leaveFirstNote(page);
  await writeAt(page, 't', 400, 'Passing');
  await expect(statusLine(page, 'Saved')).toBeVisible();
  const { gap, bringBack } = rollBack();
  const gaps = [gap];
  try {
    await expect(statusLine(page, 'Saved')).toBeVisible({ timeout: 30_000 });

    // A text left without a character goes, on a condition the older instances do not know.
    await clickObject(page, 'Text: Passing');
    await page.keyboard.press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Escape');
    await expect.poll(() => seen.refusals, { timeout: 30_000 }).toBeGreaterThan(1);
    await writeAt(page, 'n', 800, 'Written meanwhile');
    await expect(statusLine(page, 'Saved')).toHaveCount(0);
  } finally {
    gaps.push(bringBack());
  }

  await expect(statusLine(page, 'Saved')).toBeVisible({ timeout: 30_000 });
  const { refusals, connections } = seen;
  const other = await showBoard(await aylin.newPage(), board);
  await expect(objectOn(other, 'Note, Straw: Written meanwhile')).toBeVisible();
  await expect(objectOn(other, /^Text/)).toHaveCount(0);
  // The same connection takes further changes, so nothing is repeated any more.
  await writeAt(page, 'n', 1100, 'Afterwards');
  await expect(objectOn(other, 'Note, Straw: Afterwards')).toBeVisible();
  await expect(statusLine(page, 'Saved')).toBeVisible();
  expect(seen).toEqual({ refusals, connections });
  forgetRefusals(watched.findings, refused, gaps);
});

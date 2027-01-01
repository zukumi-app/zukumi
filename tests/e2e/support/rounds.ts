import { readFile } from 'node:fs/promises';
import { expect, type BrowserContext, type Page, type Locator } from '@playwright/test';
import {
  centerOf,
  inBoardMenu,
  networkOf,
  objectOn,
  openBoardPage,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import type { Color } from '../pixels.ts';
import { openPage } from '../real-server.ts';
import { answerOf, textIn } from '../answers.ts';
import { isRecord, isText } from '../../../scripts/json.ts';

export const strip = (page: Page): Locator => page.getByRole('region', { name: 'Workshop' });

export const dialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: 'Incognito', exact: true });

export const announced = (page: Page, text: string): Locator =>
  page.locator('[aria-live]').filter({ hasText: text });

/** Invented words, so that they cannot appear anywhere by chance. */
export const secret = 'Brabbelwutz Quinkeldei';

export const longWait = { timeout: 20_000 };

export async function openStart(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await page.getByRole('button', { name: 'Start Incognito' }).click();
  await expect(dialog(page)).toBeVisible();
}

export async function openMore(page: Page): Promise<void> {
  await dialog(page).getByRole('button', { name: 'More settings' }).click();
}

export async function start(page: Page): Promise<void> {
  await dialog(page).getByRole('button', { name: 'Start', exact: true }).click();
  await expect(announced(page, 'Incognito has begun.')).toHaveCount(1, longWait);
}

export async function begin(page: Page): Promise<void> {
  await openStart(page);
  await start(page);
}

/**
 * The second person writes a hidden note without a connection while the first one reveals the round.
 * Afterwards they look at what was not saved.
 */
export async function missReveal(
  leading: BrowserContext,
  writing: BrowserContext,
  board: string,
): Promise<[Page, Page]> {
  const first = await openBoardPage(leading, board);
  await writeNotes(first, 'Open');
  const second = await writing.newPage();
  const network = await networkOf(second);
  await showBoard(second, board);
  await begin(first);
  await expect(strip(second)).toContainText('Incognito');
  network.cut();
  await writeHidden(second, secret);
  await reveal(first);
  await expect(announced(first, 'All notes are visible now.')).toHaveCount(1, longWait);
  network.restore();
  await second
    .getByRole('banner')
    .getByRole('button', { name: 'Something was not saved' })
    .filter({ visible: true })
    .click(longWait);
  return [first, second];
}

/** Clicks free space in the middle, which also belongs to a part of the board. */
export async function writeHidden(page: Page, text: string): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.mouse.click(width / 2 + 180, height / 2 + 120);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, new RegExp(text))).toHaveCount(1);
}

/** The round leaves the tools of whoever leads it alone, so they choose the note first. */
export async function writeHiddenAsLeader(page: Page, text: string): Promise<void> {
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  await writeHidden(page, text);
}

/** Comes in with a link and a name, as somebody without an account. */
export async function joinAsGuest(
  owner: BrowserContext,
  guest: BrowserContext,
  baseURL: string | undefined,
  board: string,
): Promise<Page> {
  const response = await owner.request.post(`/api/boards/${board}/links`, {
    data: { right: 'edit', expiresAt: new Date(Date.now() + 86_400_000).toISOString() },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(201);
  const token = await textIn(response, 'token');
  const page = await openPage(guest, `/join#${token}`);
  await page.getByLabel('What is your name?').fill('Pia Lindgren');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible({ timeout: 15_000 });
  return page;
}

/** Everything the server sends to a page over its live connections from now on. */
export function messagesTo(page: Page): string[] {
  const messages: string[] = [];
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => messages.push(payload.toString()));
  });
  return messages;
}

/** What a pointer of somebody else looks like, and where on the canvas it is. */
export function pointersOn(page: Page): Promise<string[]> {
  return page
    .locator('[data-area=canvas] [style*="will-change"]')
    .evaluateAll((pointers) => pointers.map((pointer) => pointer.outerHTML));
}

export function nameOnCanvas(page: Page, name: string): Locator {
  return page.locator('[data-area=canvas]').getByText(name);
}

/** What stands at an object, apart from the same name at a pointer. */
export function signOnCanvas(page: Page, name: string): Locator {
  return page
    .locator('[data-area=canvas] div:not([style*="will-change"] *, :has(*))')
    .getByText(name, { exact: true });
}

/** Stands at the note somebody else has open for writing. A pointer has a name as well, but no pencil. */
export function writingSignOf(page: Page, name: string): Locator {
  return page
    .locator('[data-area=canvas] div:not([style*="will-change"]):has(> svg)')
    .filter({ hasText: name });
}

/** The colour that stands for a person everywhere on the board. */
export async function colorOf(person: BrowserContext, page: Page): Promise<Color> {
  const response = await person.request.get('/api/me');
  const { person: me } = await answerOf(response, isRecord);
  if (!isRecord(me) || !isText(me['color'])) throw new Error('Nobody is signed in');
  return page.evaluate((name) => {
    const context = document.createElement('canvas').getContext('2d');
    if (context === null) throw new Error('No canvas to read the colour with');
    const styles = getComputedStyle(document.documentElement);
    context.fillStyle = styles.getPropertyValue(`--zk-color-person-${name}`);
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
    return [red, green, blue] as const;
  }, me['color']);
}

/** Whether the middle of the object is within the page. */
export async function isInView(page: Page, name: RegExp): Promise<boolean> {
  const { x, y } = await centerOf(objectOn(page, name));
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  return x > 0 && y > 0 && x < width && y < height;
}

/** Saves the board as a file and gives its text. */
export async function exportAs(page: Page, format: string): Promise<string> {
  await (await inBoardMenu(page, 'Export …', { within: 'Export and files' })).click();
  const exporting = page.getByRole('dialog', { name: 'Export board' });
  await exporting.getByRole('radio', { name: format }).click();
  // Before that there is nothing to save. A table has no preview that would tell.
  const button = exporting.getByRole('button', { name: 'Download' });
  await expect(button).toHaveAttribute('aria-disabled', 'false');
  const saved = page.waitForEvent('download');
  await button.click();
  const content = await readFile(await (await saved).path(), 'utf8');
  await expect(exporting).toHaveCount(0);
  return content;
}

export async function reveal(page: Page): Promise<void> {
  await strip(page).getByRole('button', { name: 'Reveal', exact: true }).click();
}

/** Everybody has had time to read, and the names and pointers are back. */
export async function untilEnded(page: Page): Promise<void> {
  await expect(page.getByText('Incognito has ended.')).toBeVisible(longWait);
}

/** The moment in which the text appears, by a clock that no page can set. */
export function appearanceOf(page: Page, text: string): Promise<number> {
  return page.evaluate(
    (wanted) =>
      new Promise<number>((resolve) => {
        const look = (): void => {
          const names = [...document.querySelectorAll('[data-area=canvas] [role=group]')];
          if (names.some((each) => each.getAttribute('aria-label')?.includes(wanted) === true)) {
            resolve(performance.timeOrigin + performance.now());
          } else requestAnimationFrame(look);
        };
        look();
      }),
    text,
  );
}

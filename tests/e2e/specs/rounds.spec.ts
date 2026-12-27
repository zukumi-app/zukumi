import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import {
  centerOf,
  clickObject,
  drawFrame,
  giveCardToJonas,
  inBoardMenu,
  networkOf,
  objectOn,
  openBoardPage,
  outOfReach,
  scrollTo,
  settledCenterOf,
  showBoard,
  tooSmall,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { shows, type Color } from '../pixels.ts';
import { ownPreferences } from '../preferences.ts';
import {
  createAssigningBoard,
  createBoard,
  giveRight,
  idOf,
  openPage,
  test,
} from '../real-server.ts';
import { needsServer } from '../stack.ts';

const strip = (page: Page) => page.getByRole('region', { name: 'Workshop' });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Incognito', exact: true });
const announced = (page: Page, text: string) =>
  page.locator('[aria-live]').filter({ hasText: text });
/** Invented words, so that they cannot appear anywhere by chance. */
const secret = 'Brabbelwutz Quinkeldei';
const longWait = { timeout: 20_000 };

async function openStart(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await page.getByRole('button', { name: 'Start Incognito' }).click();
  await expect(dialog(page)).toBeVisible();
}

async function openMore(page: Page): Promise<void> {
  await dialog(page).getByRole('button', { name: 'More settings' }).click();
}

async function start(page: Page): Promise<void> {
  await dialog(page).getByRole('button', { name: 'Start', exact: true }).click();
  await expect(announced(page, 'Incognito has begun.')).toHaveCount(1, longWait);
}

async function begin(page: Page): Promise<void> {
  await openStart(page);
  await start(page);
}

/**
 * The second person writes a hidden note without a connection while the first one reveals the round.
 * Afterwards they look at what was not saved.
 */
async function missReveal(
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
async function writeHidden(page: Page, text: string): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.mouse.click(width / 2 + 180, height / 2 + 120);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, new RegExp(text))).toHaveCount(1);
}

/** The round leaves the tools of whoever leads it alone, so they choose the note first. */
async function writeHiddenAsLeader(page: Page, text: string): Promise<void> {
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  await writeHidden(page, text);
}

/** Comes in with a link and a name, as somebody without an account. */
async function joinAsGuest(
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
  const { token } = (await response.json()) as { token: string };
  const page = await openPage(guest, `/join#${token}`);
  await page.getByLabel('What is your name?').fill('Pia Lindgren');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible({ timeout: 15_000 });
  return page;
}

/** Everything the server sends to a page over its live connections from now on. */
function messagesTo(page: Page): string[] {
  const messages: string[] = [];
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => messages.push(payload.toString()));
  });
  return messages;
}

/** What a pointer of somebody else looks like, and where on the canvas it is. */
function pointersOn(page: Page): Promise<string[]> {
  return page
    .locator('[data-area=canvas] [style*="will-change"]')
    .evaluateAll((pointers) => pointers.map((pointer) => pointer.outerHTML));
}

function nameOnCanvas(page: Page, name: string) {
  return page.locator('[data-area=canvas]').getByText(name);
}

/** Stands at the note somebody else has open for writing. A pointer has a name as well, but no pencil. */
function writingSignOf(page: Page, name: string) {
  return page
    .locator('[data-area=canvas] div:not([style*="will-change"]):has(> svg)')
    .filter({ hasText: name });
}

/** The colour that stands for a person everywhere on the board. */
async function colorOf(person: BrowserContext, page: Page): Promise<Color> {
  const response = await person.request.get('/api/me');
  const me = (await response.json()) as { person: { color: string } };
  return page.evaluate((name) => {
    const context = document.createElement('canvas').getContext('2d');
    if (context === null) throw new Error('No canvas to read the colour with');
    const styles = getComputedStyle(document.documentElement);
    context.fillStyle = styles.getPropertyValue(`--sr-color-person-${name}`);
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
    return [red, green, blue] as const;
  }, me.person.color);
}

/** Whether the middle of the object is within the page. */
async function isInView(page: Page, name: RegExp): Promise<boolean> {
  const { x, y } = await centerOf(objectOn(page, name));
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  return x > 0 && y > 0 && x < width && y < height;
}

/** Saves the board as a file and gives its text. */
async function exportAs(page: Page, format: string): Promise<string> {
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

async function reveal(page: Page): Promise<void> {
  await strip(page).getByRole('button', { name: 'Reveal', exact: true }).click();
}

/** The moment in which the text appears, by a clock that no page can set. */
function appearanceOf(page: Page, text: string): Promise<number> {
  return page.evaluate(
    (wanted) =>
      new Promise<number>((resolve) => {
        const look = (): void => {
          const names = [...document.querySelectorAll('[data-area=canvas] [role=group]')];
          if (names.some((each) => each.getAttribute('aria-label')?.includes(wanted))) {
            resolve(performance.timeOrigin + performance.now());
          } else requestAnimationFrame(look);
        };
        look();
      }),
    text,
  );
}

if (needsServer) {
  test('WRK-04 AK1: with the start opened should only ask about the names and suggest the whole board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Start'));
    await writeNotes(page, 'Open');

    await openStart(page);

    await expect(dialog(page).getByRole('radio')).toHaveCount(3);
    await expect(
      dialog(page).getByRole('radio', { name: 'Show names after turning it off' }),
    ).toBeChecked();
    await expect(dialog(page).getByRole('combobox')).toHaveCount(0);
    await openMore(page);
    await expect(dialog(page).getByRole('combobox', { name: 'Area' })).toContainText(
      'The whole board',
    );
    await expect(dialog(page).getByRole('combobox', { name: 'Duration' })).toContainText(
      'No time limit',
    );
  });

  test('PER-11 AK1, WRK-04: with "incognito" typed into the search for commands should open the start', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Search'));
    await writeNotes(page, 'Open');
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox', { name: 'Search for a command' }).fill('incognito');

    await page.keyboard.press('Enter');

    await expect(dialog(page)).toBeVisible();
  });

  test('WRK-04 AK8: with a round on the whole board should leave the notes from before open for everybody', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Open ones', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Salad');
    const second = await openBoardPage(jonas, board);
    await expect(objectOn(second, /: Salad\b/)).toHaveCount(1);
    await begin(first);

    await second.keyboard.press('Escape');
    const { x, y } = await centerOf(objectOn(second, /: Salad\b/));
    await second.mouse.dblclick(x, y);
    await expect(writingField(second)).toBeFocused();
    // Not every browser takes the caret to the end with one key.
    await second.keyboard.press('ControlOrMeta+a');
    await second.keyboard.press('ArrowRight');
    await second.keyboard.type(' and bread');
    await second.keyboard.press('Escape');

    await expect(objectOn(first, /: Salad and bread\b/)).toHaveCount(1, longWait);
    await expect(objectOn(first, 'Hidden note')).toHaveCount(0);
    await strip(second).getByRole('button', { name: 'Who sees what' }).click();
    await expect(strip(second)).toContainText('Notes that were there before stay visible');
  });

  test('WRK-04 AK8: with an empty note opened during a round should go on in a hidden one beside it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Prepared', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Salad');
    const second = await openBoardPage(jonas, board);
    const place = await centerOf(objectOn(second, /: Salad\b/));
    await second.mouse.dblclick(place.x, place.y);
    await expect(writingField(second)).toBeFocused();
    await second.keyboard.press('ControlOrMeta+a');
    await second.keyboard.press('Delete');
    await second.keyboard.press('Escape');
    await expect(objectOn(first, /: empty\b/)).toHaveCount(1, longWait);
    await begin(first);

    await second.keyboard.press('Escape');
    await second.mouse.dblclick(place.x, place.y);
    await expect(second.getByText('You are writing in a hidden one next to it.')).toBeVisible();
    await second.keyboard.type(secret);

    await expect(objectOn(second, new RegExp(secret))).toHaveCount(1);
    await expect(objectOn(first, 'Hidden note')).toHaveCount(1, longWait);
    await expect(objectOn(first, new RegExp(secret))).toHaveCount(0);
  });

  test('WRK-04 AK8: with the text tool chosen during a round should say once that everyone sees it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Seen by all'));
    await writeNotes(page, 'Open');
    await begin(page);

    await page.getByRole('button', { name: 'Text', exact: true }).click();

    const hint = page.locator('.notice').filter({ hasText: 'Only notes are hidden.' });
    await hint.getByRole('button', { name: 'Close' }).click();
    await expect(hint).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Shape', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Shape', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(hint).toHaveCount(0);
  });

  test('WRK-04 AK1, AK2: with only the visible part chosen should hide the notes there as well', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Visible part', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await openStart(first);
    await openMore(first);
    await selectOption(first, 'Area', 'What you see right now');
    await start(first);

    await writeHidden(second, secret);

    await expect(objectOn(first, 'Hidden note')).toHaveCount(1, longWait);
    await reveal(first);
    await expect(objectOn(first, new RegExp(secret))).toHaveCount(1, longWait);
  });

  test('WRK-04 AK2, WRK-06 AK3: with a hidden note should show others a sheet, and the text after the reveal', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Hidden', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await begin(first);

    await writeHidden(second, secret);

    await expect(objectOn(first, 'Hidden note')).toHaveCount(1);
    await expect(objectOn(first, new RegExp(secret))).toHaveCount(0);
    await reveal(first);
    await expect(objectOn(first, new RegExp(secret))).toHaveCount(1, longWait);
    await expect(objectOn(second, new RegExp(secret))).toHaveCount(1);
    await expect(objectOn(first, 'Hidden note')).toHaveCount(0);
    await expect(announced(first, 'All notes are visible now.')).toHaveCount(1);
  });

  test('WRK-07 AK2: with a click on a note after the reveal should select it instead of adding one', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Ready to vote', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await begin(first);
    await writeHidden(second, secret);
    await reveal(first);
    await expect(objectOn(first, new RegExp(secret))).toHaveCount(1, longWait);

    await clickObject(second, new RegExp(secret));

    await expect(second.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    await expect(objectOn(second, /^Note/)).toHaveCount(2);
  });

  test('WRK-02 AK1: with a timer and a round without limit should show the time and offer the reveal', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Both');
    const response = await mira.request.put(`/api/boards/${board}/workshop/timer`, {
      data: { durationMs: 300_000 },
      headers: { origin: baseURL ?? '' },
    });
    expect(response.status()).toBe(200);
    const briefed = await mira.request.patch(`/api/boards/${board}/workshop`, {
      data: { brief: 'What makes our summer party special?' },
      headers: { origin: baseURL ?? '' },
    });
    expect(briefed.status()).toBe(200);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Open');
    await begin(page);
    // One line for what to do and one for everything that acts on it.
    expect((await strip(page).boundingBox())?.height).toBeLessThan(90);

    await strip(page).getByRole('button', { name: '+5 minutes' }).click();

    await expect(strip(page).getByRole('timer')).toContainText(/^9:\d\d/);
    await reveal(page);
    await expect(strip(page)).toContainText(/Reveal in \d/);
  });

  test('WRK-04, WRK-06: with two people and a guest should go from the start through a reload to the reveal', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Whole way', jonas);
    const leading = await mira.newPage();
    const received = messagesTo(leading);
    await showBoard(leading, board);
    await writeNotes(leading, 'Open');
    const second = await openBoardPage(jonas, board);
    const guest = await joinAsGuest(mira, await openBrowser(), baseURL, board);
    const [fromJonas, fromGuest] = ['Quinkeldei', 'Brabbelwutz'];

    await begin(leading);
    await expect(strip(second)).toContainText('Incognito');
    await expect(strip(guest)).toContainText('Incognito');
    await writeHidden(second, fromJonas);
    await writeHidden(guest, fromGuest);
    await expect(objectOn(leading, 'Hidden note')).toHaveCount(2, longWait);

    for (const [page, own, other] of [
      [second, fromJonas, fromGuest],
      [guest, fromGuest, fromJonas],
    ] as const) {
      await page.reload();
      await expect(objectOn(page, new RegExp(own))).toHaveCount(1, longWait);
      await expect(objectOn(page, 'Hidden note')).toHaveCount(1);
      await expect(objectOn(page, new RegExp(other))).toHaveCount(0);
    }
    expect(received.length).toBeGreaterThan(0);
    expect(received.filter((message) => /Quinkeldei|Brabbelwutz/.test(message))).toEqual([]);

    await reveal(leading);

    for (const page of [leading, second, guest]) {
      await expect(objectOn(page, new RegExp(fromJonas))).toHaveCount(1, longWait);
      await expect(objectOn(page, new RegExp(fromGuest))).toHaveCount(1);
      await expect(objectOn(page, 'Hidden note')).toHaveCount(0);
    }
  });

  test('WRK-01 AK2: with somebody else leading the round should show it without any control', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Led', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);

    await begin(first);

    await expect(strip(first).getByRole('button', { name: 'Reveal', exact: true })).toBeVisible();
    await expect(strip(second).getByRole('button', { name: "I'm done" })).toBeVisible();
    await expect(strip(second).getByRole('button', { name: 'Reveal', exact: true })).toHaveCount(0);
    await expect(strip(second).getByRole('button', { name: /minute|Pause|End/ })).toHaveCount(0);
  });

  test('WRK-04 AK4: with only the number chosen should show others no sheet', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Only numbers', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await openStart(first);
    await openMore(first);
    await dialog(first).getByRole('radio', { name: 'Only the number of notes' }).click();
    await start(first);

    await writeHidden(second, secret);

    await expect(strip(first)).toContainText('1 note', longWait);
    await expect(objectOn(first, 'Hidden note')).toHaveCount(0);
  });

  test('BRD-08 AK2: with a note only its author sees should count it in the details of nobody else', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Counted', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await openStart(first);
    await openMore(first);
    await dialog(first).getByRole('radio', { name: 'Only the number of notes' }).click();
    await start(first);
    await writeHidden(second, secret);
    await expect(strip(first)).toContainText('1 note', longWait);

    for (const page of [first, second]) {
      await (await inBoardMenu(page, 'Details', { within: 'Board' })).click();
    }

    const objects = (page: Page) =>
      page.getByRole('dialog', { name: 'Details of “Counted”' }).getByRole('definition').nth(2);
    await expect(objects(first)).toHaveText('1');
    await expect(objects(second)).toHaveText('2');
  });

  test('WRK-04 AK4: with only the number chosen should tell it for each frame', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Frames', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    // Large enough for a whole note, otherwise it would count as outside.
    const size = { width: 380, height: 320 };
    await drawFrame(first, 60, 130, 'Ideas', size);
    await drawFrame(first, 840, 130, 'Risks', size);
    const second = await openBoardPage(jonas, board);
    await openStart(first);
    await openMore(first);
    await dialog(first).getByRole('radio', { name: 'Only the number of notes' }).click();
    await start(first);

    const { x, y } = await settledCenterOf(objectOn(second, 'Frame: Risks'));
    await second.mouse.click(x, y);
    await expect(writingField(second)).toBeFocused();
    await second.keyboard.type(secret);

    await strip(first).getByRole('button', { name: 'Who sees what' }).click();
    await expect(strip(first)).toContainText('Risks: 1 note', longWait);
    await expect(strip(first)).not.toContainText('Ideas');
  });

  test('WRK-04 AK11: with a note far away from the frame of the round should follow it there', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Far away', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    await drawFrame(first, 150, 150, 'Ideas');
    const second = await openBoardPage(jonas, board);
    await openStart(first);
    await openMore(first);
    await selectOption(first, 'Area', 'Frame: Ideas');
    await start(first);
    await second.mouse.move(640, 360);
    await second.mouse.wheel(5_000, 0);
    await expect(objectOn(second, 'Frame: Ideas')).toHaveCount(0);

    await writeHidden(second, secret);

    await expect(objectOn(second, new RegExp(secret))).toBeInViewport();
    await expect(objectOn(second, 'Frame: Ideas')).toHaveCount(1);
  });

  test('WRK-04 AK7: with the page loaded again should show the own hidden notes', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Reload');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Open');
    await begin(page);
    await writeHiddenAsLeader(page, secret);

    await page.reload();

    await expect(objectOn(page, new RegExp(secret))).toHaveCount(1, longWait);
  });

  test('WRK-04 AK7: with the page loaded again in the middle of a word should keep what was typed', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Middle'));
    await writeNotes(page, 'Open');
    await begin(page);
    await page.getByRole('button', { name: 'Note', exact: true }).click();
    await page.mouse.click(820, 480);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type(secret);

    await page.reload();

    await expect(objectOn(page, new RegExp(secret))).toHaveCount(1, longWait);
  });

  test('WRK-04 AK7: with the connection lost while writing should save the note afterwards', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Cut', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await jonas.newPage();
    const network = await networkOf(second);
    await showBoard(second, board);
    await begin(first);
    await expect(strip(second)).toContainText('Incognito');
    network.cut();

    await writeHidden(second, secret);
    network.restore();

    await expect(objectOn(first, 'Hidden note')).toHaveCount(1, longWait);
  });

  test('WRK-06 AK2: with a note after the reveal should ask, and show it to everybody on request', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Late', jonas);
    const [first, second] = await missReveal(mira, jonas, board);

    await second.getByRole('button', { name: 'Add for everyone' }).click();

    await expect(objectOn(first, new RegExp(secret))).toHaveCount(1, longWait);
    await expect(second.getByRole('button', { name: 'Add for everyone' })).toHaveCount(0);
  });

  test('WRK-05 AK3: with the time for late notes over should keep the text until the person inserts it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Too late', jonas);
    const [first, second] = await missReveal(mira, jonas, board);
    // The answer of the server a day later.
    await second.route('**/late', (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        json: { type: 'about:blank', status: 409, code: 'round_over', requestId: randomUUID() },
      }),
    );

    await second.getByRole('button', { name: 'Add for everyone' }).click();

    const kept = second.getByRole('article').filter({ hasText: secret });
    await expect(kept).toContainText('This note can no longer be added');
    await expect(objectOn(second, new RegExp(secret))).toHaveCount(0);
    await expectAccessible(second);
    await kept.getByRole('button', { name: 'Insert as a new note' }).click();
    await expect(objectOn(first, new RegExp(secret))).toHaveCount(1, longWait);
  });

  test('WRK-05 AK3: with a stack duplicated during a round should not show others an empty one', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Stack', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Bread', 'Milk');
    await first.keyboard.press('ControlOrMeta+a');
    await first
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Arrange' })
      .click();
    await first.getByRole('button', { name: 'Stack notes' }).click();
    const second = await openBoardPage(jonas, board);
    const stacks = (page: Page) => objectOn(page, /^Stack of/);
    await expect(stacks(second)).toHaveCount(1);
    await begin(first);
    await expect(strip(second)).toContainText('Incognito');

    // The round has chosen the tool for notes.
    await second.getByRole('button', { name: 'Select', exact: true }).click();
    await clickObject(second, /^Stack of/);
    await second.keyboard.press('ControlOrMeta+d');

    // The name of the stack only says what lies on top.
    await expect(objectOn(second, /Bread/)).toHaveCount(1);
    await expect(objectOn(first, 'Hidden note')).toHaveCount(2, longWait);
    // Changes keep their order, so an empty stack would be there before the frame.
    await drawFrame(second, 60, 130, 'Later');
    await expect(objectOn(first, 'Frame: Later')).toHaveCount(1, longWait);
    await expect(stacks(first)).toHaveCount(1);
    await expect(stacks(second)).toHaveCount(1);
  });

  test('WRK-04 AK9: with somebody done should tell everybody the number and no name', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Done', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await begin(first);

    await strip(second).getByRole('button', { name: "I'm done" }).click();

    await expect(strip(first)).toContainText('1 of 2 done', longWait);
    await expect(strip(first)).not.toContainText('Jonas');
    await strip(second).getByRole('button', { name: 'Go on writing' }).click();
    await expect(strip(first)).toContainText('0 of 2 done', longWait);
  });

  test('WRK-05 AK1, AK4, AK5: with an anonymous round should say what is stored before it starts', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Anonymous'));
    await openStart(page);

    await openMore(page);
    await expect(dialog(page).getByRole('radio', { name: 'Blank sheets' })).toBeVisible();

    await dialog(page).getByRole('radio', { name: 'Never store names' }).click();

    await expect(dialog(page)).toContainText('Names are not stored and will never appear.');
    await expect(dialog(page)).toContainText(
      'Zukumi stores no names with your notes. Whoever runs the server can read the text and, with technical effort, find out who sends it.',
    );
    await expect(dialog(page)).toContainText('With fewer than four people here');
    await expect(dialog(page).getByRole('radio', { name: 'Blank sheets' })).toHaveCount(0);
    await expectAccessible(page, true);
  });

  test('WRK-05 AK1: with an anonymous round running should tell everybody that names never appear', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Never', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await openStart(first);
    await dialog(first).getByRole('radio', { name: 'Never store names' }).click();
    await start(first);

    for (const page of [first, second]) {
      await strip(page).getByRole('button', { name: 'Who sees what' }).click();

      await expect(strip(page)).toContainText('Names are not stored and will never appear.');
      await expect(strip(page).getByRole('radio')).toHaveCount(0);
    }
  });

  test('WRK-05 AK4: with few people and several frames should warn about both before an anonymous round', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Warnings'));
    await writeNotes(page, 'Open');
    await drawFrame(page, 150, 150, 'Ideas');
    await drawFrame(page, 900, 150, 'Risks');
    await openStart(page);
    await expect(dialog(page)).not.toContainText('Notes stay in their frame.');

    await dialog(page).getByRole('radio', { name: 'Never store names' }).click();

    await expect(dialog(page)).toContainText('With fewer than four people here', longWait);
    await expect(dialog(page)).toContainText('Notes stay in their frame.');
  });

  test('WRK-04 AK10: with somebody who may only look should offer editing only to whoever may give access', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas, emil] = [await signIn('mira'), await signIn('jonas'), await signIn('emil')];
    const board = await createBoard(mira, baseURL, 'Allow editing', jonas);
    await giveRight(mira, baseURL, board, await idOf(emil), 'comment');
    const [first, second] = [await openBoardPage(mira, board), await openBoardPage(jonas, board)];
    await openBoardPage(emil, board);

    for (const [page, count] of [
      [first, 1],
      [second, 0],
    ] as const) {
      await openStart(page);

      await expect(dialog(page)).toContainText('1 person here cannot write', longWait);
      await expect(
        dialog(page).getByRole('button', { name: 'Allow editing for this workshop' }),
      ).toHaveCount(count);
    }
  });

  test('WRK-06 AK3: with a clock that is wrong should show the text to everybody within 250 ms', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas, aylin] = [
      await signIn('mira'),
      await signIn('jonas'),
      await signIn('aylin'),
    ];
    await aylin.addInitScript(() => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + 90_000;
    });
    const board = await createBoard(mira, baseURL, 'Together', jonas, aylin);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const [second, third] = [await openBoardPage(jonas, board), await openBoardPage(aylin, board)];
    await begin(first);
    await writeHidden(second, secret);
    await expect(objectOn(third, 'Hidden note')).toHaveCount(1);
    const appearances = Promise.all([appearanceOf(first, secret), appearanceOf(third, secret)]);

    await reveal(first);

    const [here, there] = await appearances;
    expect(Math.abs(here - there)).toBeLessThanOrEqual(250);
  });

  test('WRK-04 AK10: with somebody who may only look should name their number before the start', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = [await signIn('mira'), await signIn('emil')];
    const board = await createBoard(mira, baseURL, 'Only looking');
    await giveRight(mira, baseURL, board, await idOf(emil), 'view');
    const page = await openBoardPage(mira, board);
    const looking = await emil.newPage();
    await looking.goto(`/boards/${board}`);
    await expect(looking.getByText('You can only view this board.')).toBeVisible();

    await openStart(page);

    await expect(dialog(page)).toContainText('1 person here cannot write on this board', longWait);
  });

  test('WRK-04 AK8: with the round beginning while writing should leave the open note and go on hidden', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'In between', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await second.getByRole('button', { name: 'Note', exact: true }).click();
    await second.mouse.click(900, 400);
    await second.keyboard.type('Before');

    await begin(first);
    await expect(second.getByText('Your last note stays visible to everyone')).toBeVisible();
    await second.keyboard.type(secret);

    await expect(objectOn(first, /: Before$/)).toHaveCount(1);
    await expect(objectOn(first, 'Hidden note')).toHaveCount(1);
    await expect(objectOn(second, new RegExp(secret))).toHaveCount(1);
  });

  test('WRK-06 AK2: with the countdown stopped should let everybody go on without a limit', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Go on'));
    await writeNotes(page, 'Open');
    await begin(page);
    await reveal(page);
    await expect(strip(page)).toContainText(/Reveal in \d/);

    await strip(page).getByRole('button', { name: 'Cancel the countdown' }).click();

    await expect(strip(page)).not.toContainText(/Reveal in \d/);
    await writeHiddenAsLeader(page, secret);
  });

  test('BAR-01: with the keyboard alone should start a round, write and reveal', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keys'));
    await writeNotes(page, 'Open');
    await page.getByRole('button', { name: 'Workshop', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Start Incognito' }).press('Enter');
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Start', exact: true }).press('Enter');
    await expect(announced(page, 'Incognito has begun.')).toHaveCount(1, longWait);

    await page.getByRole('button', { name: 'Note', exact: true }).press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type(secret);
    await page.keyboard.press('Escape');
    await strip(page).getByRole('button', { name: 'Reveal', exact: true }).press('Enter');

    await expect(announced(page, 'All notes are visible now.')).toHaveCount(1, longWait);
    await expect(objectOn(page, new RegExp(secret))).toHaveCount(1);
  });

  test('BAR-04: with 390 px and the part about the round arriving late should still show it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 390, height: 780 });
    const released = Promise.withResolvers<undefined>();
    await page.route('**/_nuxt/*.js', async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (body.includes('rounds.goOn')) await released.promise;
      await route.fulfill({ response, body });
    });
    await showBoard(page, await createBoard(mira, baseURL, 'Late'));
    await openStart(page);
    await dialog(page).getByRole('button', { name: 'Start', exact: true }).click();
    await expect(strip(page)).toContainText('Incognito', longWait);

    released.resolve(undefined);

    await expect(strip(page).getByRole('button', { name: 'Who sees what' })).toBeVisible();
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-04, BAR-08 AK1: with 390 px and the ${colorScheme} scheme should fit and be accessible`, async ({
      signIn,
      baseURL,
    }, testInfo) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Narrow'));
      await page.setViewportSize({ width: 390, height: 780 });
      await page.emulateMedia({ colorScheme });
      await openStart(page);
      await page.screenshot({ path: testInfo.outputPath('start.png') });
      await openMore(page);
      expect(await overflow(page)).toBe(0);
      await expectAccessible(page, true);
      await page.screenshot({ path: testInfo.outputPath('more.png') });
      await start(page);

      await strip(page).getByRole('button', { name: 'Who sees what' }).click();

      expect(await overflow(page)).toBe(0);
      expect(await tooSmall(page, 24)).toEqual([]);
      await expectAccessible(page);
      await page.screenshot({ path: testInfo.outputPath('strip.png') });
    });
  }

  test('BAR-06 AK3: with 400 % zoom should start Incognito, write, reveal and turn it off', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    // What a page 1280 px wide has left when the browser enlarges it.
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'Open');
    await openStart(page);
    await expect(dialog(page)).toBeInViewport({ ratio: 1 });
    await openMore(page);
    expect(await overflow(page)).toBe(0);
    await start(page);
    await expect(strip(page)).toBeInViewport({ ratio: 1 });
    expect(await outOfReach(strip(page))).toEqual([]);
    const tools = page.getByRole('toolbar', { name: 'Tools' });
    await scrollTo(page, strip(page), tools);
    expect(await outOfReach(page.getByRole('toolbar', { name: 'View' }))).toEqual([]);
    await scrollTo(page, tools, strip(page), -400);
    const details = strip(page).getByRole('button', { name: 'Who sees what' });
    await details.click();
    await expect(details).toHaveAttribute('aria-expanded', 'true');
    expect(await overflow(page)).toBe(0);
    await details.click();

    await page.getByRole('button', { name: 'Note', exact: true }).press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type(secret);
    await page.keyboard.press('Escape');
    // A narrow page keeps what controls the time behind a button.
    await strip(page).getByRole('button', { name: 'Timer' }).click();
    await reveal(page);

    await expect(announced(page, 'All notes are visible now.')).toHaveCount(1, longWait);
    await expect(objectOn(page, new RegExp(secret))).toHaveCount(1);
    const turnOff = page.getByRole('button', { name: 'Turn off Incognito' });
    await expect(turnOff).toBeInViewport({ ratio: 1 });
    await turnOff.click();
    await expect(turnOff).toHaveCount(0);
    expect(await overflow(page)).toBe(0);
  });

  test('WRK-04 AK12, AK13, AK14: with three people should show neither places nor names until incognito is turned off', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas, aylin] = [
      await signIn('mira'),
      await signIn('jonas'),
      await signIn('aylin'),
    ];
    const board = await createBoard(mira, baseURL, 'Places', jonas, aylin);
    const leading = await openBoardPage(mira, board);
    await writeNotes(leading, 'Open');
    const [second, third] = [await openBoardPage(jonas, board), await openBoardPage(aylin, board)];
    await second.mouse.move(300, 300);
    await second.mouse.move(320, 320);
    await expect(nameOnCanvas(third, 'Jonas')).toBeVisible();

    await begin(leading);
    await expect(third.getByText('Pointers and names are hidden for everyone')).toBeVisible();
    await expect(nameOnCanvas(third, 'Jonas')).toHaveCount(0);
    const gathered = await pointersOn(third);
    await writeHidden(second, secret);
    await reveal(leading);
    await expect(objectOn(third, new RegExp(secret))).toHaveCount(1, longWait);
    await second.getByRole('button', { name: 'Select', exact: true }).click();
    await clickObject(second, new RegExp(secret));
    await second.mouse.move(500, 500, { steps: 5 });
    await expect(objectOn(third, /Author:/)).toHaveCount(0);

    expect(gathered).toHaveLength(2);
    expect(await pointersOn(third)).toEqual(gathered);
    await leading.getByRole('button', { name: 'Turn off Incognito' }).click();
    await expect(objectOn(third, /Author: Jonas/)).toHaveCount(1, longWait);
    await expect(nameOnCanvas(third, 'Jonas')).toHaveCount(1);
    const parked = await pointersOn(third);
    await second.mouse.move(700, 400, { steps: 5 });
    await expect(async () => {
      expect(await pointersOn(third)).not.toEqual(parked);
    }).toPass(longWait);
  });

  test('WRK-04 AK12: with the pointers of others hidden should not show the gathered ones either', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'No pointers', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await jonas.newPage();
    // The account would keep the choice, also for the same case in the next browser.
    await ownPreferences(second, { showOtherPointers: true });
    await showBoard(second, board);
    await second.getByRole('button', { name: 'Hide the pointers of others' }).click();

    await begin(first);

    await expect(strip(second)).toBeVisible();
    await expect.poll(async () => (await pointersOn(first)).length).toBe(1);
    expect(await pointersOn(second)).toEqual([]);
  });

  test('WRK-04 AK14: with Incognito turned on should offer nobody to follow, and still bring everybody together', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Together again', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await second.getByRole('button', { name: '2 people here, show all' }).click();
    await expect(second.getByRole('button', { name: 'Follow Mira Sandhoff' })).toBeVisible();

    await begin(first);

    await expect(second.getByRole('button', { name: 'Follow Mira Sandhoff' })).toHaveCount(0);
    await first.getByRole('button', { name: 'Workshop', exact: true }).click();
    await first.getByRole('button', { name: 'Bring everyone to me' }).click();
    await expect(second.getByText('has brought everyone together.')).toBeVisible();
  });

  test('WRK-04 AK13: with the list open should name nobody until Incognito is turned off', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'List'));
    await writeNotes(page, 'Paint');
    await page.getByRole('banner').getByRole('button', { name: 'List', exact: true }).click();
    const list = page.getByRole('complementary', { name: 'List' });
    await expect(list).toContainText('Mira Sandhoff');

    await begin(page);

    await expect(list).toContainText('Paint');
    await expect(list).not.toContainText('Mira');
    await reveal(page);
    await page.getByRole('button', { name: 'Turn off Incognito' }).click(longWait);
    await expect(list).toContainText('Mira Sandhoff', longWait);
  });

  test('WRK-04 AK13: with a card, a figure and a reaction should name nobody until Incognito is turned off', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createAssigningBoard(mira, baseURL, 'Names', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint', 'Brush');
    const other = await openBoardPage(jonas, board);
    await clickObject(other, /: Paint\b/);
    await other.getByRole('button', { name: 'React' }).click();
    await other.getByRole('button', { name: 'Heart' }).click();
    await page.keyboard.press('Escape');
    await giveCardToJonas(page);
    await page.getByRole('button', { name: 'More for Jonas Perlich' }).click();
    await page.getByRole('menuitem', { name: 'Put on the board' }).click();
    const named = page
      .locator('[data-area=canvas]')
      .getByRole('group', { name: /Jonas Perlich|Mira Sandhoff/ });
    await expect(named).toHaveCount(4);
    await expect(nameOnCanvas(page, '❤️ 1')).toBeVisible();

    await begin(page);

    await expect(named).toHaveCount(0);
    await expect(objectOn(page, 'Figure without a name')).toHaveCount(1);
    await expect(nameOnCanvas(page, '❤️ 1')).toBeVisible();
    await clickObject(page, /^Card: Buy seeds/);
    await page.getByRole('button', { name: 'Due date and labels' }).click();
    await expect(page.getByLabel('Due date', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Assigned to')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await clickObject(page, /: Paint\b/);
    await expect(page.getByRole('button', { name: 'React' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Assigned to' })).toHaveCount(0);
    await reveal(page);
    await page.getByRole('button', { name: 'Sort notes' }).click(longWait);
    const sorting = page.getByRole('dialog', { name: 'Sort notes' });
    await expect(sorting.getByRole('radio', { name: 'Colour' })).toBeVisible();
    await expect(sorting.getByRole('radio', { name: 'Person' })).toHaveCount(0);
    await sorting.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Turn off Incognito' }).click();
    await expect(named).toHaveCount(4, longWait);
  });

  test('WRK-04 AK13: with a card somebody takes care of should name nobody in files and in the summary', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createAssigningBoard(mira, baseURL, 'Files', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    await openBoardPage(jonas, board);
    await giveCardToJonas(page);
    await begin(page);

    const files = [await exportAs(page, 'Table (CSV)'), await exportAs(page, 'Drawing (SVG)')];
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Finish workshop' }).click();
    const closing = page.getByRole('dialog', { name: 'Finish workshop' });
    await expect(closing).toContainText('Buy seeds');
    await expect(closing).not.toContainText('Jonas');
    await page.keyboard.press('Escape');
    await reveal(page);
    await page.getByRole('button', { name: 'Turn off Incognito' }).click(longWait);
    await expect(objectOn(page, /taken care of by Jonas/)).toHaveCount(1, longWait);
    const later = await exportAs(page, 'Table (CSV)');

    for (const content of files) {
      expect(content).toContain('Buy seeds');
      expect(content).not.toMatch(/Jonas|Mira/);
    }
    expect(later).toContain('Jonas Perlich');
  });

  test('WRK-04 AK13: with somebody pointing, selecting and put on the board should show their colour in the header, but neither on the board nor on the map', async ({
    signIn,
    baseURL,
  }) => {
    test.slow();
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Colours', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    const other = await openBoardPage(jonas, board);
    const people = page.getByRole('banner').getByRole('button', { name: /people here, show all$/ });
    await people.click();
    await page.getByRole('button', { name: 'More for Jonas Perlich' }).click();
    await page.getByRole('menuitem', { name: 'Put on the board' }).click();
    await expect(objectOn(page, /^Figure of Jonas/)).toHaveCount(1);
    await people.click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Overview map' }).click();
    const map = page.getByRole('img', { name: /^Overview map/ });
    const color = await colorOf(jonas, page);
    await clickObject(other, /: Paint\b/);
    await expect.poll(() => shows(map, color)).toBe(true);
    await expect.poll(() => shows(objectOn(page, /: Paint\b/), color, 8)).toBe(true);

    await begin(page);
    await writeHidden(other, secret);
    await other.getByRole('button', { name: 'Select', exact: true }).click();
    await clickObject(other, /: Paint\b/);
    await expect(objectOn(page, 'Hidden note')).toHaveCount(1);

    expect(await shows(map, color)).toBe(false);
    expect(await shows(page.getByRole('main'), color)).toBe(false);
    expect(await shows(people, color)).toBe(true);
    await reveal(page);
    await expect(objectOn(page, new RegExp(secret))).toHaveCount(1, longWait);
    expect(await shows(page.getByRole('main'), color)).toBe(false);
    await page.getByRole('button', { name: 'Turn off Incognito' }).click();
    await expect.poll(() => shows(objectOn(page, /^Figure of Jonas/), color), longWait).toBe(true);
    // The map only knows where they point once they move.
    await other.mouse.move(500, 500, { steps: 5 });
    await expect.poll(() => shows(map, color)).toBe(true);
  });

  test('WRK-04 AK14: with a presentation going on should keep showing the slides to everybody', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Slides', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    await drawFrame(first, 200, 120, 'Welcome');
    await drawFrame(first, 200, 420, 'Ideas');
    await first.keyboard.press('Escape');
    const second = await openBoardPage(jonas, board);
    await first.getByRole('button', { name: 'Workshop', exact: true }).click();
    await first.getByRole('button', { name: 'Start presentation' }).click();
    const slide = second.getByRole('region', { name: 'Presentation' }).getByRole('status');
    await expect(slide).toHaveText('Slide 1 of 2: Welcome', longWait);
    await begin(first);
    await expect(strip(second)).toContainText('Incognito');

    await first.keyboard.press('PageDown');

    await expect(slide).toHaveText('Slide 2 of 2: Ideas');
  });

  test('WRK-04 AK14: with somebody still writing when Incognito is turned off should show it only once they open a note anew', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Still writing', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await begin(first);
    await second.getByRole('button', { name: 'Select', exact: true }).click();
    await clickObject(second, /: Open\b/);
    await second.keyboard.press('Enter');
    await expect(writingField(second)).toBeFocused();
    await second.keyboard.type(' window');
    await expect(objectOn(first, /window/)).toHaveCount(1);
    await reveal(first);

    await first.getByRole('button', { name: 'Turn off Incognito' }).click(longWait);

    // The place of their pointer comes with the same news, so by then a sign would be there as well.
    await expect(second.getByRole('region', { name: 'All notes are visible now.' })).toHaveCount(0);
    await expect(nameOnCanvas(first, 'Jonas')).toBeVisible();
    const parked = await pointersOn(first);
    await second.mouse.move(700, 400, { steps: 5 });
    await expect.poll(() => pointersOn(first)).not.toEqual(parked);
    await expect(writingField(second)).toBeFocused();
    await expect(writingSignOf(first, 'Jonas')).toHaveCount(0);
    await second.keyboard.press('Escape');
    await second.keyboard.press('Enter');
    await expect(writingSignOf(first, 'Jonas')).toBeVisible();
  });

  test('WRK-06 AK5: with the reveal should bring the notes into view for the moderator, and for others on request', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Shown', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await begin(first);
    await writeHidden(second, secret);
    for (const page of [first, second]) {
      await page.mouse.move(640, 360);
      await page.mouse.wheel(4_000, 3_000);
    }

    await reveal(first);

    await expect(objectOn(first, new RegExp(secret))).toHaveCount(1, longWait);
    await expect.poll(() => isInView(first, new RegExp(secret))).toBe(true);
    expect(await isInView(second, new RegExp(secret))).toBe(false);
    await second.getByRole('button', { name: 'Show', exact: true }).click();
    await expect.poll(() => isInView(second, new RegExp(secret))).toBe(true);
  });

  test('WRK-06 AK5: with everything in view at the reveal should neither move nor enlarge the board', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Still', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await begin(first);
    // Close to the toolbar but not under it.
    const { x, y } = await settledCenterOf(objectOn(second, /: Open$/));
    await second.mouse.click(x + 380, y + 165);
    await expect(writingField(second)).toBeFocused();
    await second.keyboard.type(secret);
    await second.keyboard.press('Escape');
    await expect(objectOn(first, 'Hidden note')).toHaveCount(1);
    await clickObject(first, /: Open$/);
    await expect(first.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    const before = await objectOn(first, /: Open$/).boundingBox();

    await reveal(first);

    await expect(objectOn(first, new RegExp(secret))).toHaveCount(1, longWait);
    await expect(first.getByRole('toolbar', { name: 'Selected objects' })).toHaveCount(0);
    expect(await objectOn(first, /: Open$/).boundingBox()).toEqual(before);
  });

  test('WRK-06 AK5, WRK-04 AK15: with the reveal over should offer to vote', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Vote next'));
    await writeNotes(page, 'First', 'Second');
    await begin(page);
    await reveal(page);

    await page.getByRole('button', { name: 'Start vote' }).click(longWait);

    await expect(page.getByLabel('Question')).toBeVisible();
  });

  test('WRK-06 AK5: with the reveal over should offer to sort the notes', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Next'));
    await writeNotes(page, 'First', 'Second');
    await begin(page);
    await reveal(page);

    await page.getByRole('button', { name: 'Sort notes' }).click(longWait);

    await expect(page.getByRole('dialog', { name: 'Sort notes' })).toBeVisible();
  });
}

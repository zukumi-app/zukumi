import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  centerOf,
  clickObject,
  holdChanges,
  inBoardMenu,
  networkOf,
  objectOn,
  openBoardPage,
  outOfReach,
  scrollTo,
  showBoard,
  tabThrough,
  tooSmall,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const commentTool = (page: Page) =>
  page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Comment' });
const card = (page: Page) => page.getByRole('dialog', { name: /comment|Resolved/i });
const pins = (page: Page) => page.locator('[data-pin]').filter({ visible: true });
const list = (page: Page) => page.getByRole('complementary', { name: 'Comments' });
const listButton = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: /^Comments/ });

/** A board with one note, on which Mira has written a comment. */
async function commentOnNote(page: Page, text: string): Promise<void> {
  await writeNotes(page, 'Repair corner');
  await commentTool(page).click();
  const { x, y } = await centerOf(objectOn(page, /Repair corner/));
  await page.mouse.click(x, y);
  await page.keyboard.type(text);
  await card(page).getByRole('button', { name: 'Send' }).click();
  await expect(card(page).getByRole('log')).toContainText(text);
}

/** Starts a comment over HTTP, for tests about what follows. */
async function putComment(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
  body: object[],
): Promise<string> {
  const id = crypto.randomUUID();
  const response = await context.request.post(`/api/boards/${board}/comments`, {
    data: {
      id,
      comment: crypto.randomUUID(),
      anchor: { type: 'point', at: { x: -150, y: -150 } },
      body,
    },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.ok()).toBe(true);
  return id;
}

const words = (text: string) => ({ type: 'text', text });

if (needsServer) {
  test('ZUS-07 AK1: with the tool, the note and "Send" clicked should comment on the note', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));

    await commentOnNote(page, 'Who has the key?');

    await expect(pins(page)).toHaveAccessibleName('1 comment, started by Mira Sandhoff');
  });

  test('ZUS-07 AK1: with the note not saved yet should send the comment once it is', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const changes = await holdChanges(page);
    await showBoard(page, await createBoard(mira, baseURL, 'Tool wall'));
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/comments')) sent.push('comment');
    });
    await writeNotes(page, 'Repair corner');
    await page.keyboard.press('c');
    await page.keyboard.type('Who has the key?');

    await card(page).getByRole('button', { name: 'Send' }).click();

    await expect(page.getByText(/^This will go ahead as soon as/)).toBeVisible();
    await expect(card(page).getByRole('textbox')).toHaveValue('Who has the key?');
    expect(sent).toEqual([]);
    await expectAccessible(page, true);
    changes.letGo();
    await expect(card(page).getByRole('log')).toContainText('Who has the key?');
    expect(sent).toEqual(['comment']);
  });

  test('ZUS-07 AK1, ZUS-04 AK3: with the connection lost and the card closed should send the comment after the note', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const network = await networkOf(page);
    await showBoard(page, await createBoard(mira, baseURL, 'Tool wall'));
    network.cut();
    await writeNotes(page, 'Repair corner');
    await page.keyboard.press('c');
    await page.keyboard.type('Who has the key?');
    await card(page).getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText(/^This will go ahead as soon as/)).toBeVisible();
    await card(page).getByRole('button', { name: 'Close' }).click();

    network.restore();

    await expect(pins(page)).toHaveAccessibleName('1 comment, started by Mira Sandhoff');
    await pins(page).click();
    await expect(card(page).getByRole('log')).toContainText('Who has the key?');
    await expect(card(page).getByRole('textbox', { name: 'Write a reply' })).toHaveValue('');
  });

  test('ZUS-07 AK1: with the keyboard only should write at the selected note', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await writeNotes(page, 'Repair corner');
    await page.keyboard.press('c');
    await page.keyboard.type('Who has the key?');

    await page.keyboard.press('ControlOrMeta+Enter');

    await expect(card(page).getByRole('log')).toContainText('Who has the key?');
    await expect(pins(page)).toHaveCount(1);
  });

  test('ZUS-07 AK1: with the board just opened should not move any tool or button afterwards', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const page = await mira.newPage();
    await page.addInitScript(() => {
      const places: Record<string, number[]> = {};
      Object.assign(globalThis, { places });
      const look = (): void => {
        for (const area of ['toolbar', 'header']) {
          const buttons = document.querySelectorAll(`[data-area="${area}"] button`);
          for (const button of buttons) {
            const name = button.getAttribute('aria-label') ?? button.textContent.trim();
            const { x, width } = button.getBoundingClientRect();
            // The title follows the length of the name, everything else stands to the right.
            if (width === 0 || name === 'Tool wall') continue;
            const known = (places[`${area} ${name}`] ??= []);
            if (!known.includes(Math.round(x))) known.push(Math.round(x));
          }
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await showBoard(page, board);

    await expect(listButton(page)).toBeVisible();
    await page.waitForLoadState('networkidle');

    const places = await page.evaluate(
      () => (globalThis as unknown as { places: Record<string, number[]> }).places,
    );
    expect(Object.keys(places)).toContain('toolbar Comment');
    // A pixel comes from the typeface, which arrives after the first picture.
    const moved = Object.entries(places).filter(
      ([, known]) => Math.max(...known) - Math.min(...known) > 2,
    );
    expect(moved).toEqual([]);
  });

  test('ZUS-07 AK2: with the note moved should take its pin along', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await commentOnNote(page, 'Too far left');
    await page.keyboard.press('Escape');
    const before = await centerOf(pins(page));
    const { x, y } = await centerOf(objectOn(page, /Repair corner/));

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 40, { steps: 4 });
    await page.mouse.up();

    await expect
      .poll(async () => {
        const after = await centerOf(pins(page));
        return Math.hypot(after.x - before.x - 60, after.y - before.y - 40);
      })
      .toBeLessThan(20);
  });

  test('ZUS-07 AK3: with an answer should show it to the others at once', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const [first, second] = [await openBoardPage(mira, board), await openBoardPage(aylin, board)];
    await pins(first).click();
    await pins(second).click();

    await card(second).getByRole('textbox', { name: 'Write a reply' }).fill('Yes, at ten');
    await card(second).getByRole('button', { name: 'Send' }).click();

    await expect(card(first).getByRole('log')).toContainText('Yes, at ten');
  });

  test('ZUS-07 AK3: with a comment deleted should bring it back with "Undo"', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    await pins(page).click();
    await card(page)
      .getByRole('button', { name: /^Options for the comment/ })
      .click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(pins(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Undo' }).last().click();

    await expect(pins(page)).toHaveCount(1);
  });

  test('ZUS-07 AK3: with a comment edited should show the new words', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    await pins(page).click();
    await card(page)
      .getByRole('button', { name: /^Options for the comment/ })
      .click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();

    await card(page).getByRole('textbox', { name: 'Edit' }).fill('Is Sunday fine?');
    await card(page).getByRole('button', { name: 'Save' }).click();

    await expect(card(page).getByRole('log')).toContainText('Is Sunday fine?');
    await expect(card(page).getByRole('log')).toContainText('(edited)');
  });

  test('ZUS-07 AK3: with a link to a comment should open the board at the thread', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const thread = await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);

    const page = await openBoardPage(mira, `${board}#comment=${thread}`);

    await expect(card(page).getByRole('log')).toContainText('Is Saturday fine?');
  });

  test('ZUS-07 AK3: with the note deleted while somebody writes a reply should keep the text', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    const page = await openBoardPage(mira, board);
    await commentOnNote(page, 'Who has the key?');
    const other = await openBoardPage(aylin, board);
    await pins(other).click();
    await card(other)
      .getByRole('textbox', { name: 'Write a reply' })
      .fill('I will ask on Saturday');
    await page.keyboard.press('Escape');
    await clickObject(page, /Repair corner/);

    await page.keyboard.press('Delete');

    await expect(card(other).getByRole('textbox', { name: 'Write a comment' })).toHaveValue(
      'I will ask on Saturday',
    );
    await expect(other.getByText(/^Someone deleted the comment/)).toBeVisible();
  });

  test('ZUS-07 AK3: with the card closed while changing a comment should still have the text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    await pins(page).click();
    await card(page)
      .getByRole('button', { name: /^Options for the comment/ })
      .click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await card(page).getByRole('textbox', { name: 'Edit' }).fill('Is Sunday fine?');
    await card(page).getByRole('button', { name: 'Close' }).click();

    await pins(page).click();

    await expect(card(page).getByRole('textbox', { name: 'Edit' })).toHaveValue('Is Sunday fine?');
  });

  test('ZUS-07 AK4: with a thread resolved should move it to "Resolved"', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    await listButton(page).click();
    await list(page)
      .getByRole('button', { name: /Is Saturday fine/ })
      .click();

    await card(page).getByRole('button', { name: 'Mark as resolved' }).click();

    await expect(list(page).getByText(/^No open comments/)).toBeVisible();
    await expect(pins(page)).toHaveCount(0);
    await list(page).getByRole('button', { name: 'Resolved' }).click();
    await expect(list(page).getByRole('button', { name: /Is Saturday fine/ })).toBeVisible();
  });

  test('ZUS-07 AK6: with something new should mark it until the person has opened it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(aylin, board);
    await expect(listButton(page)).toContainText('1 unread');

    await page.getByRole('button', { name: /^New: 1 comment/ }).click();

    await expect(listButton(page)).not.toContainText('unread');
    await page.reload();
    await expect(pins(page)).toHaveAccessibleName('1 comment, started by Mira Sandhoff');
  });

  test('ZUS-07 AK1: with the page loaded again should put begun texts back until they are sent', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    const reply = card(page).getByRole('textbox', { name: 'Write a reply' });
    const comment = card(page).getByRole('textbox', { name: 'Write a comment' });
    await pins(page).click();
    await reply.fill('Saturday works');
    await page.keyboard.press('Escape');
    await commentTool(page).click();
    await page.mouse.click(400, 500);
    await comment.fill('Who has the key?');

    await page.reload();
    await pins(page).click();
    await expect(reply).toHaveValue('Saturday works');
    await page.keyboard.press('Escape');
    await commentTool(page).click();
    await page.mouse.click(400, 500);
    await expect(comment).toHaveValue('Who has the key?');
    await card(page).getByRole('button', { name: 'Send' }).click();
    await expect(card(page).getByRole('log')).toContainText('Who has the key?');

    const kept = await page.evaluate(() => Object.values(sessionStorage).join(' '));
    expect(kept).toContain('Saturday works');
    expect(kept).not.toContain('Who has the key?');
  });

  test('ZUS-07 AK1: with the person signed out should leave no begun text in the tab', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await commentTool(page).click();
    await page.mouse.click(400, 500);
    await card(page).getByRole('textbox', { name: 'Write a comment' }).fill('Who has the key?');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /settings and sign out/ }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/sign-in/);

    expect(await page.evaluate(() => Object.values(sessionStorage).join(' '))).not.toContain(
      'Who has the key?',
    );
  });

  test('ZUG-03 AK1: with the person signed out in another tab should leave no begun text and close the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await commentTool(page).click();
    await page.mouse.click(400, 500);
    await card(page).getByRole('textbox', { name: 'Write a comment' }).fill('Who has the key?');
    const kept = () => page.evaluate(() => Object.values(sessionStorage).join(' '));
    // Otherwise the end would prove nothing.
    await expect.poll(kept).toContain('Who has the key?');
    const other = await mira.newPage();
    await other.goto('/');
    await other.getByRole('button', { name: /settings and sign out/ }).click();

    await other.getByRole('button', { name: 'Sign out', exact: true }).click();

    await expect(page).toHaveURL(/sign-in/);
    // The board writes until it closes, so the tab forgets once more after that.
    await expect.poll(kept).not.toContain('Who has the key?');
  });

  test('ZUS-08 AK1: with "@" and a name should mention the person', async ({ signIn, baseURL }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    const page = await openBoardPage(mira, board);
    await commentOnNote(page, 'Look here');

    await card(page).getByRole('textbox', { name: 'Write a reply' }).fill('Can you help, @ayl');
    await page.getByRole('option', { name: /Aylin Torun/ }).click();
    await page.keyboard.type('please?');
    await page.keyboard.press('ControlOrMeta+Enter');

    await expect(card(page).getByRole('log')).toContainText('Can you help, @Aylin Torun please?');
  });

  test('ZUS-08 AK1: with somebody without access should offer to give it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await commentOnNote(page, 'Look here');
    await card(page).getByRole('textbox', { name: 'Write a reply' }).fill('@jon');
    await page.getByRole('option', { name: /Jonas Perlich.*No access/ }).click();

    await card(page).getByRole('button', { name: 'Give access' }).click();

    await expect(card(page).getByRole('textbox', { name: 'Write a reply' })).toHaveValue(
      '@Jonas Perlich ',
    );
  });

  test('ZUG-10 AK4: with the right to comment only should comment without the other tools', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = [await signIn('mira'), await signIn('emil')];
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await giveRight(mira, baseURL, board, await idOf(emil), 'comment');
    const page = await openBoardPage(emil, board);
    const tools = page.getByRole('toolbar', { name: 'Tools' });
    await expect(tools.getByRole('button', { name: 'Note' })).toHaveCount(0);

    await commentTool(page).click();
    await page.mouse.click(400, 300);
    await page.keyboard.type('From the side');
    await page.keyboard.press('ControlOrMeta+Enter');

    await expect(pins(page)).toHaveCount(1);
  });

  test('ZUS-07 AK7: with the comments hidden should show none on the board, but still count new ones', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await aylin.newPage();
    await ownPreferences(page);
    await showBoard(page, board);
    await expect(pins(page)).toHaveCount(1);

    await (await inBoardMenu(page, 'View')).click();
    const shown = page.getByRole('menuitemcheckbox', { name: 'Show comments' });
    await shown.click();

    await expect(pins(page)).toHaveCount(0);
    await putComment(mira, baseURL, board, [words('Or Sunday?')]);
    await expect(listButton(page)).toContainText('2 unread');
    await page.reload();
    await expect(listButton(page)).toContainText('2 unread');
    await expect(pins(page)).toHaveCount(0);
    await listButton(page).click();
    await list(page)
      .getByRole('button', { name: /Is Saturday fine/ })
      .click();
    await expect(card(page)).toBeVisible();
    await expect(pins(page)).toHaveCount(1);
  });

  test('ZUS-07 AK7: with the comments shown again should bring all pins back and keep them after a reload', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    await putComment(mira, baseURL, board, [words('Or Sunday?')]);
    const page = await aylin.newPage();
    await ownPreferences(page, { showComments: false });
    await showBoard(page, board);
    await expect(listButton(page)).toContainText('2 unread');
    await expect(pins(page)).toHaveCount(0);
    await (await inBoardMenu(page, 'View')).click();
    const shown = page.getByRole('menuitemcheckbox', { name: 'Show comments' });
    await expect(shown).not.toBeChecked();

    await shown.click();

    await expect(pins(page)).toHaveCount(2);
    await page.reload();
    await expect(pins(page)).toHaveCount(2);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`BAR-01 AK1: with the ${scheme} scheme should be accessible with thread and list open`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
      await page.emulateMedia({ colorScheme: scheme });
      await commentOnNote(page, 'Who has the key?');
      await listButton(page).click();
      await expect(list(page)).toBeVisible();

      await expectAccessible(page);
    });
  }

  test('ZUS-07 AK1: with a phone should fit and be large enough for fingers', async ({
    browser,
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const phone = await browser.newContext({
      ...(baseURL !== undefined && { baseURL }),
      hasTouch: true,
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 760 },
    });
    const page = await openBoardPage(phone, board);

    // A phone has room for them only under "More".
    await page.getByRole('banner').getByRole('button', { name: 'More', exact: true }).tap();
    await page.getByRole('menuitem', { name: /^Comments/ }).tap();
    await list(page)
      .getByRole('button', { name: /Is Saturday fine/ })
      .tap();

    await expect(card(page)).toBeInViewport({ ratio: 1 });
    await expect(list(page)).toHaveCount(0);
    expect(await overflow(page)).toBe(0);
    expect(await tooSmall(page, 24)).toEqual([]);
    await phone.close();
  });

  test('BAR-06 AK3: with 400 % zoom should write a comment, resolve it and find it in the list', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    // What a page 1280 px wide has left when the browser enlarges it.
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));

    await commentOnNote(page, 'Who has the key?');

    await expect(card(page)).toBeInViewport({ ratio: 1 });
    const [send, close] = ['Send', 'Close'].map((name) =>
      card(page).getByRole('button', { name, exact: true }),
    ) as [Locator, Locator];
    await scrollTo(page, card(page), close, -400);
    const hiddenAbove = await outOfReach(card(page));
    await scrollTo(page, card(page), send);
    const hiddenBelow = await outOfReach(card(page));
    expect(hiddenAbove.filter((name) => hiddenBelow.includes(name))).toEqual([]);
    await close.focus();
    const stops = await tabThrough(page, card(page), async (stop) => {
      await expect(stop).toBeInViewport({ ratio: 1 });
    });
    expect(stops).toBeGreaterThan(3);
    expect(await overflow(page)).toBe(0);
    await scrollTo(page, card(page), close, -400);
    await close.click();
    await expect(card(page)).toHaveCount(0);
    await (await inBoardMenu(page, 'Comments')).click();
    await expect(list(page)).toBeInViewport({ ratio: 1 });
    await list(page)
      .getByRole('button', { name: /Who has the key/ })
      .click();
    await card(page).getByRole('button', { name: 'Mark as resolved' }).click();
    await expect(page.getByText('Comment resolved.')).toBeVisible();
    await expect(pins(page)).toHaveCount(0);
  });
}

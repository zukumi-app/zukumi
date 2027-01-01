import { expect, type Locator } from '@playwright/test';
import {
  inBoardMenu,
  openBoardPage,
  outOfReach,
  scrollTo,
  showBoard,
  tabThrough,
  tooSmall,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import {
  card,
  pins,
  list,
  listButton,
  commentOnNote,
  putComment,
  words,
} from '../support/comments.ts';

if (needsServer) {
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

  test('ZUS-07 AK4: with the comments failed to load should offer another attempt in the list', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await mira.newPage();
    const address = `**/api/boards/${board}/comments`;
    await page.route(address, (route) => route.abort());
    await showBoard(page, board);
    await listButton(page).click();
    const again = list(page).getByRole('button', { name: 'Try again' });
    await expect(again).toBeVisible();
    await page.unroute(address);

    await again.click();

    await expect(list(page).getByRole('button', { name: /Is Saturday fine/ })).toBeVisible();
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

  test('ZUS-07 AK1: with the keyboard open on a phone should keep the button for sending above it', async ({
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
      viewport: { width: 390, height: 844 },
    });
    const page = await openBoardPage(phone, board);
    await pins(page).tap();
    await card(page).getByRole('textbox', { name: 'Write a reply' }).fill('Saturday works');
    const send = card(page).getByRole('button', { name: 'Send' });
    await expect(send).toBeEnabled();

    // As if a keyboard took the lower part of the screen. No browser under test shows a real one.
    await page.evaluate(() => {
      const viewport = globalThis.visualViewport;
      if (viewport === null) throw new Error('This browser has no visual viewport');
      Object.defineProperty(viewport, 'height', { configurable: true, value: 450 });
      viewport.dispatchEvent(new Event('resize'));
    });

    await expect
      .poll(() => send.evaluate((button) => button.getBoundingClientRect().bottom))
      .toBeLessThanOrEqual(450);
    expect((await card(page).boundingBox())?.y).toBeGreaterThanOrEqual(0);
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
    const named = (name: string): Locator => card(page).getByRole('button', { name, exact: true });
    const [send, close] = [named('Send'), named('Close')];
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

import { expect } from '@playwright/test';
import {
  inBoardMenu,
  loseNote,
  objectOn,
  openBoardPage,
  outOfReach,
  scrollTo,
  settledCenterOf,
  showBoard,
  tooSmall,
  writeNotes,
} from '../board-page.ts';
import { overflow } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { isWholeInSight, openEnlargedWithVote, pointOnBoard, zooms } from '../support/narrow.ts';
import { chooseColor } from '../support/colors.ts';

if (needsServer) {
  for (const { zoom, width, height } of zooms) {
    test(`BAR-06 AK3: with ${zoom} zoom should still offer every choice for the view`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Enlarged'));
      await page.setViewportSize({ width, height });

      await page.getByRole('button', { name: 'View, zoom 100%' }).click();

      const menu = page.getByRole('menu');
      await expect(menu.getByRole('menuitem', { name: 'Zoom in' })).toBeVisible();
      await expect(menu.getByRole('menuitem', { name: 'Zoom out' })).toBeVisible();
      await expect(menu.getByRole('menuitemcheckbox', { name: /Mouse wheel zooms/ })).toBeVisible();
    });

    test(`BAR-06 AK3: with ${zoom} zoom should reach every tool and every choice for a note`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await page.setViewportSize({ width, height });
      await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));

      await writeNotes(page, 'One');

      for (const name of ['Selected objects', 'Tools']) {
        const bar = page.getByRole('toolbar', { name });
        await expect(bar).toBeInViewport({ ratio: 1 });
        for (const button of await bar.getByRole('button').all()) {
          await button.scrollIntoViewIfNeeded();
          await expect(button).toBeInViewport({ ratio: 0.9 });
        }
        // Nothing but the bar itself has moved.
        await expect(bar).toBeInViewport({ ratio: 1 });
      }
    });

    test(`BAR-06 AK3: with ${zoom} zoom should colour a note and insert a card`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await page.setViewportSize({ width, height });
      await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
      await writeNotes(page, 'One');

      const bar = page.getByRole('toolbar', { name: 'Selected objects' });
      await chooseColor(bar, 'Mint');
      await expect(objectOn(page, 'Note, Mint: One')).toHaveCount(1);
      await page.getByRole('button', { name: 'Insert more' }).click();
      await page.getByRole('button', { name: 'Card', exact: true }).click();

      await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
    });

    test(`BAR-06 AK3: with ${zoom} zoom should keep every control outside the canvas in reach`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(
        mira,
        await createBoard(mira, baseURL, 'A board with a rather long name'),
      );
      await writeNotes(page, 'One');

      await page.setViewportSize({ width, height });

      await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeInViewport({ ratio: 1 });
      expect(await outOfReach(page.getByRole('banner'))).toEqual([]);
      expect(await outOfReach(page.getByRole('toolbar', { name: 'View' }))).toEqual([]);
      expect(await overflow(page)).toBe(0);
    });
  }

  for (const [height, overflowY] of [
    [400, 'visible'],
    [399, 'auto'],
  ] as const) {
    test(`BAR-06 AK3: with a window ${String(height)} px high should have bars that scroll together: ${overflowY}`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Height'));

      await page.setViewportSize({ width: 844, height });

      await expect(page.locator('.places')).toHaveCSS('overflow-y', overflowY);
    });
  }

  test('BAR-06 AK3: with bars that scroll together should leave wheel, drag and click beside them to the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openEnlargedWithVote(mira, baseURL);
    // Large enough to reach below the bar also after scrolling.
    await page.keyboard.press('ControlOrMeta+=');
    await page.keyboard.press('ControlOrMeta+=');
    const note = objectOn(page, /^Note, Straw: One/);
    await expect.poll(async () => (await note.boundingBox())?.width).toBeGreaterThan(230);
    const before = await settledCenterOf(note);
    const [vote, tools] = [
      page.getByRole('region', { name: 'Vote', exact: true }),
      page.getByRole('toolbar', { name: 'Tools' }),
    ];
    await scrollTo(page, vote, tools);
    await scrollTo(page, tools, vote, -400);
    expect(await settledCenterOf(note)).toEqual(before);
    const beside = await pointOnBoard(page);

    await page.mouse.move(beside.x, beside.y);
    await page.mouse.wheel(0, 30);
    await expect.poll(async () => (await settledCenterOf(note)).y).toBeLessThan(before.y - 10);
    const scrolled = await settledCenterOf(note);
    const start = await pointOnBoard(page);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 40, start.y, { steps: 5 });
    await page.mouse.up();

    await expect.poll(async () => (await settledCenterOf(note)).x).toBeGreaterThan(scrolled.x + 20);
    await expect(note).toHaveAttribute('aria-current', 'true');
    expect(await page.locator('.places').evaluate(({ scrollTop }) => scrollTop)).toBe(0);
  });

  test('BAR-06 AK3: with 400 % zoom should name the people on the board under "More"', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Enlarged', aylin);
    const [page] = await Promise.all([openBoardPage(mira, board), openBoardPage(aylin, board)]);
    await page.setViewportSize({ width: 320, height: 256 });

    await page.getByRole('button', { name: 'More', exact: true }).click();

    await expect(page.getByRole('menuitem', { name: /Aylin Torun/ })).toBeVisible();
  });

  for (const [name, title] of [
    ['Comments', 'Comments'],
    ['People', 'People'],
  ] as const) {
    test(`BAR-06 AK3: with 400 % zoom, a vote and "${name}" chosen should show the panel high enough for the mouse`, async ({
      signIn,
      baseURL,
    }) => {
      const page = await openEnlargedWithVote(await signIn('mira'), baseURL);

      await (await inBoardMenu(page, name)).click();

      const panel = page.getByRole('complementary', { name: title });
      await expect(panel).toBeInViewport({ ratio: 0.99 });
      expect((await panel.boundingBox())?.height).toBeGreaterThanOrEqual(120);
      const close = panel.getByRole('button', { name: 'Close' });
      expect(await isWholeInSight(close)).toBe(true);
      await close.click();
      await expect(panel).toHaveCount(0);
    });
  }

  test('BAR-06 AK3: with a wide but low window should show a panel above the toolbar', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Low'));
    await page.setViewportSize({ width: 1280, height: 256 });

    await page.getByRole('banner').getByRole('button', { name: 'Comments' }).click();

    const panel = await page.locator('[data-area="panel"]').boundingBox();
    const toolbar = await page.getByRole('toolbar', { name: 'Tools' }).boundingBox();
    expect(panel?.height).toBeGreaterThanOrEqual(160);
    expect((panel?.y ?? 0) + (panel?.height ?? 0)).toBeLessThanOrEqual(toolbar?.y ?? 0);
  });

  for (const [action, dialog, submenu] of [
    ['Share', 'Share “Winter party in the yard”', {}],
    ['Board settings', 'Board settings', { within: 'Board' }],
    ['Shortcuts', 'Shortcuts', {}],
  ] as const) {
    test(`BAR-06 AK3: with "${action}" chosen under "More" on a phone should open it and return the focus`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Winter party in the yard');
      const page = await openBoardPage(mira, board);
      await page.setViewportSize({ width: 390, height: 844 });
      await (await inBoardMenu(page, action, submenu)).click();
      await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();

      await page.keyboard.press('Escape');

      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'More', exact: true })).toBeFocused();
    });
  }

  test('BAR-06 AK3: with comments chosen under "More" on a phone should show their list', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Winter party'));
    await page.setViewportSize({ width: 390, height: 844 });

    await (await inBoardMenu(page, 'Comments')).click();

    await expect(page.getByRole('complementary', { name: 'Comments' })).toBeVisible();
  });

  test('BAR-06 AK3: with three others on a page of 820 px should still leave room for the name', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas, aylin, lotte] = await Promise.all([
      signIn('mira'),
      signIn('jonas'),
      signIn('aylin'),
      signIn('lotte'),
    ]);
    const board = await createBoard(mira, baseURL, 'Winter party in the yard', jonas, aylin, lotte);
    const [page] = await Promise.all([openBoardPage(mira, board), openBoardPage(jonas, board)]);
    await Promise.all([openBoardPage(aylin, board), openBoardPage(lotte, board)]);
    await page.setViewportSize({ width: 820, height: 844 });
    await expect(page.getByRole('button', { name: '4 people here, show all' })).toBeVisible();

    const name = await page.getByLabel('Name of the board').boundingBox();

    expect(name?.width).toBeGreaterThanOrEqual(160);
  });

  for (const width of [390, 640, 820]) {
    test(`BAR-06 AK3: with a page of ${String(width)} px should leave room for the name of the board`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Winter party in the yard');
      const page = await openBoardPage(mira, board);

      await page.setViewportSize({ width, height: 844 });

      const name = await page.getByLabel('Name of the board').boundingBox();
      expect(name?.width).toBeGreaterThanOrEqual(160);
    });
  }

  test('BAR-04 AK2: with a low window should reach the menu for the view with an arrow key', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Enlarged'));
    // On a narrower page that menu is all there is of the view.
    await page.setViewportSize({ width: 844, height: 256 });
    const view = page.getByRole('toolbar', { name: 'View' });
    await view.getByRole('button', { name: 'Show everything' }).focus();

    await page.keyboard.press('ArrowDown');

    await expect(view.getByRole('button', { name: /^Zoom 100%/ })).toBeFocused();
  });

  test('BAR-07 AK1: with a text kept aside on a touch screen should offer a large button for it', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Enlarged', aylin);
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      isMobile: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 844 },
    });
    const [page, other] = await Promise.all([
      openBoardPage(phone, board),
      openBoardPage(aylin, board),
    ]);

    await loseNote(page, other, 'Important');

    await expect(page.getByRole('button', { name: 'Something was not saved' })).toBeVisible();
    expect(await tooSmall(page, 44)).toEqual([]);
    await phone.close();
  });
}

import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  inBoardMenu,
  loseNote,
  objectOn,
  openBoardPage,
  outOfReach,
  scrollTo,
  settledCenterOf,
  showBoard,
  tabThrough,
  tooSmall,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { overflow } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** What is left of a page 1280 px wide when the browser enlarges it. */
const zooms = [
  { zoom: '200 %', width: 640, height: 400 },
  { zoom: '400 %', width: 320, height: 256 },
] as const;

/** A vote shows a bar above the board, so that not all bars have room at once. */
async function openEnlargedWithVote(
  context: BrowserContext,
  baseURL: string | undefined,
): Promise<Page> {
  const board = await createBoard(context, baseURL, 'Enlarged');
  const page = await context.newPage();
  await page.setViewportSize({ width: 320, height: 256 });
  await showBoard(page, board);
  await writeNotes(page, 'One');
  const response = await context.request.post(`/api/boards/${board}/votes`, {
    data: {
      question: 'What comes first?',
      perPerson: 3,
      perObject: 1,
      guestsMayVote: false,
      frame: null,
      durationMs: null,
      endsAt: null,
    },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(201);
  await expect(page.getByRole('button', { name: 'End vote' })).toBeEnabled();
  // With this line the bar has its final height.
  await expect(page.getByText('0 of 1 done')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
  return page;
}

/** Whether nothing cuts off or covers a control. */
function isWholeInSight(control: Locator): Promise<boolean> {
  return control.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    // The middle of every edge, because corners are round.
    const edges = [
      [left + 1, y],
      [right - 1, y],
      [x, top + 1],
      [x, bottom - 1],
    ] as const;
    return edges.every((edge) => element.contains(document.elementFromPoint(...edge)));
  });
}

/** A place on the first note that no bar covers. */
async function pointOnBoard(page: Page): Promise<{ x: number; y: number }> {
  const box = await objectOn(page, /^Note, Straw: One/).boundingBox();
  if (box === null) throw new Error('The note is not shown');
  const point = await page.evaluate(({ x: left, y: top, width, height }) => {
    const canvas = document.querySelector('[data-area="canvas"]');
    for (let y = top + 20; y < Math.min(top + height - 20, innerHeight - 4); y += 4) {
      for (let x = left + 20; x < left + width - 20; x += 4) {
        const around = [-6, 6].map((by) => document.elementFromPoint(x, y + by));
        if (around.every((found) => canvas?.contains(found) === true)) return { x, y };
      }
    }
    return null;
  }, box);
  if (point === null) throw new Error('Bars cover the whole note');
  return point;
}

if (needsServer) {
  for (const { zoom, width, height } of zooms) {
    test(`BAR-06 AK3: with ${zoom} zoom should still offer every choice for the view`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Enlarged'));
      await page.setViewportSize({ width, height });

      await page.getByRole('button', { name: /^Zoom 100%/ }).click();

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
      await bar.getByRole('button', { name: 'Mint', exact: true }).click();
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
    const note = objectOn(page, /^Note, Straw: One/);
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

  test('BAR-06 AK3: with a note selected on a page at 400 % should see every button of its bar', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'One');
    const bar = page.getByRole('toolbar', { name: 'Selected objects' });
    const buttons = bar.getByRole('button');
    await buttons.first().focus();
    const seen: string[] = [];

    for (let left = await buttons.count(); left > 0; left -= 1) {
      const focused = bar.locator(':focus');
      const name = (await focused.getAttribute('aria-label')) ?? '';
      seen.push(name);
      await expect.poll(() => isWholeInSight(focused), { message: name }).toBe(true);
      await page.keyboard.press('ArrowRight');
    }

    expect(seen).toEqual(expect.arrayContaining(['Straw', 'Lock', 'Delete', 'More']));
  });

  test('BAR-06 AK3: with a double click where the button to delete appears should write instead of deleting', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'One');
    const remove = page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Delete' });
    const { x, y } = await settledCenterOf(remove);
    await page.keyboard.press('Escape');
    await expect(remove).toBeHidden();
    await page.mouse.click(x, y);
    // Only a bar that is there already can take the second click.
    await expect.poll(() => settledCenterOf(remove)).toEqual({ x, y });

    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });

    await expect(writingField(page)).toBeFocused();
    await expect(objectOn(page, /^Note, Straw: One/)).toBeAttached();
  });

  test('BAR-06 AK3: with a double click that wrote before should still delete with a single click', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'One');
    const remove = page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Delete' });
    const { x, y } = await settledCenterOf(remove);
    await page.keyboard.press('Escape');
    await expect(remove).toBeHidden();
    await page.mouse.dblclick(x, y);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.press('Escape');

    await remove.click();

    await expect(objectOn(page, /^Note, Straw: One/)).toHaveCount(0);
  });

  test('BAR-06 AK3: with a note being written on a page at 400 % should keep its text in sight', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'One');

    await page.keyboard.press('Enter');

    await expect(page.getByRole('toolbar', { name: 'Text formatting' })).toBeVisible();
    const field = writingField(page);
    const isTextInSight = () =>
      field.evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        const { left, right, top, bottom } = text.getBoundingClientRect();
        return element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
      });
    await expect.poll(isTextInSight).toBe(true);
  });

  for (const { taps, does } of [
    { taps: 1, does: 'select' },
    { taps: 2, does: 'write' },
  ]) {
    test(`BAR-06 AK3: with ${String(taps)} taps of a finger where the button to delete appears should ${does} instead of deleting`, async ({
      signIn,
      baseURL,
      browser,
    }) => {
      const mira = await signIn('mira');
      const phone = await browser.newContext({
        ...(baseURL === undefined ? {} : { baseURL }),
        hasTouch: true,
        viewport: { width: 320, height: 256 },
        storageState: await mira.storageState(),
      });
      const page = await phone.newPage();
      await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
      await writeNotes(page, 'One');
      const remove = page
        .getByRole('toolbar', { name: 'Selected objects' })
        .getByRole('button', { name: 'Delete' });
      const { x, y } = await settledCenterOf(remove);
      await page.keyboard.press('Escape');
      await expect(remove).toBeHidden();

      for (let left = taps; left > 0; left -= 1) await page.touchscreen.tap(x, y);

      await (does === 'write'
        ? expect(writingField(page)).toBeFocused()
        : expect(remove).toBeVisible());
      await expect(objectOn(page, /^Note, Straw: One/)).toBeAttached();
      await phone.close();
    });
  }

  test('BAR-06 AK3: with Tab alone on a page at 400 % should only stop at named controls that are whole in sight', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openEnlargedWithVote(mira, baseURL);
    const areas = new Set<string>();
    await page.getByRole('link', { name: 'To the overview' }).focus();

    const stops = await tabThrough(page, page.locator('body'), async (stop) => {
      const area = await stop.evaluate(
        (control) => control.closest('[data-area]')?.getAttribute('data-area') ?? '',
      );
      areas.add(area);
      // Objects lie on the board, where bars may cover them.
      if (area === 'canvas') return;
      await expect.poll(() => isWholeInSight(stop), { message: area }).toBe(true);
    });

    expect(stops).toBeLessThan(60);
    expect([...areas]).toEqual(expect.arrayContaining(['header', 'strip', 'toolbar', 'zoom']));
  });

  test('BAR-06 AK3: with the keyboard alone on a page at 400 % should see every control that has the focus', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openEnlargedWithVote(mira, baseURL);
    const seen: string[] = [];
    await objectOn(page, /^Note, Straw: One/).focus();

    for (const [area, key] of [
      ['strip', 'Tab'],
      ['toolbar', 'ArrowRight'],
      ['zoom', 'ArrowRight'],
    ] as const) {
      const parts = page.locator(`[data-area="${area}"]`);
      await expect(async () => {
        await page.keyboard.press('F6');
        await expect(parts.locator(':focus')).toHaveCount(1, { timeout: 300 });
      }).toPass();
      const count = await parts.locator('button:visible').count();
      for (let step = 0; step < count; step += 1) {
        const focused = parts.locator(':focus');
        if ((await focused.count()) === 0) break;
        const name = await focused.evaluate(
          (control) => control.getAttribute('aria-label') ?? control.textContent.trim(),
        );
        seen.push(name);
        await expect.poll(() => isWholeInSight(focused), { message: name }).toBe(true);
        // From the last control F6 leads to the next area.
        if (step < count - 1) await page.keyboard.press(key);
      }
    }

    expect(seen).toEqual(expect.arrayContaining(['End vote', 'Note', 'Redo', 'Show everything']));
  });

  test('BAR-06 AK3: with 400 % zoom should name the people on the board under "More"', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Enlarged', aylin);
    await openBoardPage(aylin, board);
    const page = await openBoardPage(mira, board);
    await page.setViewportSize({ width: 320, height: 256 });

    await page.getByRole('button', { name: 'More', exact: true }).click();

    await expect(page.getByRole('menuitem', { name: /Aylin Torun/ })).toBeVisible();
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
    const mira = await signIn('mira');
    const others = [await signIn('jonas'), await signIn('aylin'), await signIn('lotte')];
    const board = await createBoard(mira, baseURL, 'Winter party in the yard', ...others);
    const page = await openBoardPage(mira, board);
    for (const other of others) await openBoardPage(other, board);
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

  test('BAR-04 AK2: with 400 % zoom should reach the menu for the view with an arrow key', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Enlarged'));
    await page.setViewportSize({ width: 320, height: 256 });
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
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Enlarged', aylin);
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      isMobile: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 844 },
    });
    const page = await openBoardPage(phone, board);

    await loseNote(page, await openBoardPage(aylin, board), 'Important');

    await expect(page.getByRole('button', { name: 'Something was not saved' })).toBeVisible();
    expect(await tooSmall(page, 44)).toEqual([]);
    await phone.close();
  });
}

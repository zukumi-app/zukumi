import { expect, type BrowserContext, type Page } from '@playwright/test';
import {
  centerOf,
  clickObject,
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
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import {
  strip,
  dialog,
  announced,
  secret,
  longWait,
  openStart,
  openMore,
  start,
  begin,
  writeHidden,
  isInView,
  reveal,
  appearanceOf,
  untilEnded,
} from '../support/rounds.ts';

/** A notice about the round covers the strip, as nothing else has room for it. */
async function beginEnlarged(person: BrowserContext, board: string): Promise<Page> {
  const page = await person.newPage();
  await page.setViewportSize({ width: 320, height: 256 });
  await showBoard(page, board);
  await writeNotes(page, 'Open');
  await begin(page);
  await expect(page.locator('[data-area=notice]')).toBeInViewport({ ratio: 1 });
  expect(await outOfReach(strip(page))).not.toEqual([]);
  return page;
}

/** Whatever the page does with its next picture has happened afterwards. */
function nextPictures(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
}

if (needsServer) {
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
      expect(await outOfReach(strip(page))).toEqual([]);

      await strip(page).getByRole('button', { name: 'Who sees what' }).click();

      expect(await overflow(page)).toBe(0);
      expect(await tooSmall(page, 24)).toEqual([]);
      await expectAccessible(page);
      await page.screenshot({ path: testInfo.outputPath('strip.png') });
    });
  }

  test('BAR-06 AK3: with 400 % zoom and a notice left alone should uncover the strip', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await beginEnlarged(mira, await createBoard(mira, baseURL, 'Left alone'));

    await page.mouse.move(5, 5);

    // It ends by itself after six seconds.
    await expect.poll(() => outOfReach(strip(page)), { timeout: 8_000 }).toEqual([]);
  });

  test('BAR-06 AK3: with 400 % zoom should close a notice for a key that moves the focus below it, but not for the page', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await beginEnlarged(mira, await createBoard(mira, baseURL, 'Below the notice'));
    const hint = page.locator('[data-area=notice]');

    await strip(page).getByRole('button', { name: 'Who sees what' }).focus();
    await nextPictures(page);
    await expect(hint).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Tab');

    await expect(strip(page).getByRole('button', { name: "I'm done" })).toBeFocused();
    await expect(hint).toHaveCount(0, { timeout: 1_000 });
    expect(await outOfReach(strip(page))).toEqual([]);
  });

  test('BAR-06 AK3: with 400 % zoom should start Incognito, write, reveal and see it end', async ({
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
    const hint = page.locator('[data-area=notice]');
    await expect(hint).toBeInViewport({ ratio: 1 });
    // There is no room beside the bars, so it covers the strip until it goes.
    await hint.getByRole('button', { name: 'Close' }).click();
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
    await untilEnded(page);
    await expect(page.getByText('Incognito has ended.')).toBeInViewport({ ratio: 1 });
    expect(await overflow(page)).toBe(0);
  });

  test('WRK-06 AK5: with the notes out of view should bring everybody there before the text appears, except for whoever stays', async ({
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

    await strip(second).getByRole('button', { name: 'Stay here' }).click();
    await expect(strip(first).getByRole('button', { name: 'Back' })).toBeVisible();
    await expect.poll(() => isInView(first, /Hidden note/)).toBe(true);
    await expect(objectOn(first, new RegExp(secret))).toHaveCount(1, longWait);
    expect(await isInView(first, new RegExp(secret))).toBe(true);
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

  test('WRK-06 AK5: with the way back taken should return to exactly the same place', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Back again', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await begin(first);
    await writeHidden(second, secret);
    await second.mouse.move(640, 360);
    await second.mouse.wheel(4_000, 3_000);
    await expect.poll(() => isInView(second, new RegExp(secret))).toBe(false);
    const before = await settledCenterOf(objectOn(second, new RegExp(secret)));
    await reveal(first);
    const back = strip(second).getByRole('button', { name: 'Back' });
    await expect(back).toBeVisible(longWait);

    await back.click();

    // The view glides back.
    await expect.poll(() => centerOf(objectOn(second, new RegExp(secret)))).toEqual(before);
  });

  test('WRK-06 AK5: with somebody writing should leave their view and their text alone', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Still writing', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await begin(first);
    await writeHidden(second, secret);
    await second.mouse.move(640, 360);
    await second.mouse.wheel(4_000, 3_000);
    await expect.poll(() => isInView(second, new RegExp(secret))).toBe(false);
    await second.mouse.click(640, 360);
    await expect(writingField(second)).toBeFocused();
    await second.keyboard.type('Half a');
    const before = await settledCenterOf(writingField(second));

    await reveal(first);

    await expect(strip(second)).toContainText(/Reveal in [12]/, longWait);
    await expect(writingField(second)).toBeFocused();
    expect(await settledCenterOf(writingField(second))).toEqual(before);
  });

  test('WRK-06 AK5: with the text appearing should leave the board to it, and then cover no note', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Quiet', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Open');
    const second = await openBoardPage(jonas, board);
    await begin(first);
    await writeHidden(second, secret);
    await first.mouse.move(640, 360);
    await first.mouse.wheel(0, 3_000);
    await reveal(first);
    await expect(strip(first).getByRole('button', { name: 'Back' })).toBeVisible(longWait);
    // By then the view has long arrived.
    await expect(strip(first)).toContainText('Reveal in 1', longWait);
    const sheet = await settledCenterOf(objectOn(first, 'Hidden note'));

    await expect(objectOn(first, new RegExp(secret))).toHaveCount(1, longWait);

    await expect(first.locator('[data-area=strip]').filter({ visible: true })).toHaveCount(0);
    expect(await settledCenterOf(objectOn(first, new RegExp(secret)))).toEqual(sheet);
    await untilEnded(first);
    const [note, notice] = [
      await objectOn(first, new RegExp(secret)).boundingBox(),
      await first.getByText('Incognito has ended.').boundingBox(),
    ];
    expect((note?.y ?? Infinity) + (note?.height ?? 0)).toBeLessThan(notice?.y ?? 0);
    await expect(first.locator('[data-area=strip]').filter({ visible: true })).toHaveCount(0);
    await expect(first.getByText('Incognito has ended.')).toHaveCount(0, longWait);
    await expect(second.getByRole('button', { name: 'Show', exact: true })).toHaveCount(0);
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

    await untilEnded(page);
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Start vote' }).click();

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

    await untilEnded(page);
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Sort notes' }).click();

    await expect(page.getByRole('dialog', { name: 'Sort notes' })).toBeVisible();
  });

  test('WRK-06 AK5: with Incognito in a part of the board should offer to sort only the notes in it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Part'));
    await writeNotes(page, 'Far away');
    await page.mouse.move(640, 360);
    await page.mouse.wheel(4_000, 3_000);
    await expect.poll(() => isInView(page, /Far away/)).toBe(false);
    await page.keyboard.press('n');
    await page.mouse.click(640, 360);
    await writeNotes(page, 'First', 'Second');
    await openStart(page);
    await openMore(page);
    await dialog(page).getByRole('combobox', { name: 'Area' }).click();
    await page.getByRole('option', { name: 'What you see right now' }).click();
    await start(page);
    await reveal(page);

    await untilEnded(page);
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Sort notes' }).click();

    await expect(page.getByRole('dialog', { name: 'Sort notes' })).toContainText('2 notes');
  });
}

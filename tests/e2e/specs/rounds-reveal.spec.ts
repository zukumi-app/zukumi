import { expect } from '@playwright/test';
import {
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
} from '../support/rounds.ts';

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

    await page.getByRole('button', { name: 'Sort notes' }).click(longWait);

    await expect(page.getByRole('dialog', { name: 'Sort notes' })).toContainText('2 notes');
  });
}

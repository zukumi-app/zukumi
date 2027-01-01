import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  clickObject,
  drawFrame,
  inBoardMenu,
  networkOf,
  objectOn,
  openBoardPage,
  settledCenterOf,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import {
  strip,
  dialog,
  secret,
  longWait,
  openStart,
  openMore,
  start,
  begin,
  missReveal,
  writeHidden,
  writeHiddenAsLeader,
} from '../support/rounds.ts';

if (needsServer) {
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
    await drawFrame(first, { x: 60, y: 130, title: 'Ideas' }, size);
    await drawFrame(first, { x: 840, y: 130, title: 'Risks' }, size);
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
    await drawFrame(first, { x: 150, y: 150, title: 'Ideas' });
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

  test('WRK-06 AK2: with the answer to a late note lost should not ask the server again once the note is there', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Answer lost', jonas);
    const [first, second] = await missReveal(mira, jonas, board);
    let requests = 0;
    await second.route('**/late', async (route) => {
      requests += 1;
      await route.fetch();
      await route.abort();
    });
    const button = second.getByRole('button', { name: 'Add for everyone' });
    await button.click();
    // The panel hides the board from screen readers.
    const note = { name: new RegExp(secret), includeHidden: true };
    await expect(second.getByRole('group', note)).toHaveCount(1, longWait);
    await expect(button).toBeVisible();

    await button.click();

    await expect(button).toHaveCount(0);
    expect(requests).toBe(1);
    await expect(objectOn(first, new RegExp(secret))).toHaveCount(1);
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
    await expect(kept).toContainText('The reveal was more than 24 hours ago');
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
    await drawFrame(second, { x: 60, y: 130, title: 'Later' });
    await expect(objectOn(first, 'Frame: Later')).toHaveCount(1, longWait);
    await expect(stacks(first)).toHaveCount(1);
    await expect(stacks(second)).toHaveCount(1);
  });

  test('with somebody joining before the first answer has arrived should keep the newer warning', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = [await signIn('mira'), await signIn('emil')];
    const board = await createBoard(mira, baseURL, 'Late answer');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    const page = await openBoardPage(mira, board);
    const asked = Promise.withResolvers<undefined>();
    const allowed = Promise.withResolvers<undefined>();
    await page.route(
      '**/rounds/preview',
      async (route) => {
        const response = await route.fetch();
        asked.resolve(undefined);
        await allowed.promise;
        await route.fulfill({ response });
      },
      { times: 1 },
    );
    await openStart(page);
    await asked.promise;
    const looking = await emil.newPage();
    await looking.goto(`/boards/${board}`);
    await expect(dialog(page)).toContainText('1 person here cannot write', longWait);
    const older = page.waitForResponse('**/rounds/preview');

    allowed.resolve(undefined);

    await (await older).finished();
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(resolve);
        }),
    );
    await expect(dialog(page)).toContainText('1 person here cannot write');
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
}

import { expect } from '@playwright/test';
import {
  clickObject,
  objectOn,
  openBoardPage,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, openPage, test } from '../real-server.ts';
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
  writeHiddenAsLeader,
  joinAsGuest,
  messagesTo,
  reveal,
} from '../support/rounds.ts';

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
      dialog(page).getByRole('radio', { name: 'Show names after the reveal' }),
    ).toBeChecked();
    await expect(dialog(page).getByRole('combobox')).toHaveCount(0);
    await openMore(page);
    await expect(dialog(page).getByRole('combobox', { name: 'Area' })).toContainText('Whole board');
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

  test('WRK-02 AK1: with a timer during a round in German at 1024 px should take two lines', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira', 'de-DE');
    const board = await createBoard(mira, baseURL, 'Sommerfest');
    const response = await mira.request.put(`/api/boards/${board}/workshop/timer`, {
      data: { durationMs: 300_000 },
      headers: { origin: baseURL ?? '' },
    });
    expect(response.status()).toBe(200);
    const page = await openPage(mira, `/boards/${board}`);
    await page.setViewportSize({ width: 1024, height: 768 });
    const begun = await mira.request.post(`/api/boards/${board}/rounds`, {
      data: {
        center: { x: 0, y: 0 },
        area: { type: 'board' },
        durationMs: null,
        names: 'withheld',
        others: 'sheets',
        look: null,
      },
      headers: { origin: baseURL ?? '' },
    });
    expect(begun.ok()).toBe(true);
    const bar = page.getByRole('region', { name: 'Workshop' });
    await expect(bar.getByRole('button', { name: 'Aufdecken', exact: true })).toBeVisible();
    // Only there once the countdown is over.
    await expect(bar.getByRole('button', { name: 'Ich bin fertig' })).toBeVisible(longWait);

    // One line for the time and one for everything that acts on it.
    await expect.poll(async () => (await bar.boundingBox())?.height).toBeLessThan(90);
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

    await expect(strip(first)).toContainText('1 of 2 people done', longWait);
    await expect(strip(first)).not.toContainText('Jonas');
    await strip(second).getByRole('button', { name: 'Go on writing' }).click();
    await expect(strip(first)).toContainText('0 of 2 people done', longWait);
  });

  test('WRK-04 AK10: with somebody who may only look should offer editing only to whoever may give access', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas, emil] = [await signIn('mira'), await signIn('jonas'), await signIn('emil')];
    const board = await createBoard(mira, baseURL, 'Allow editing', jonas);
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'comment' });
    const [first, second] = [await openBoardPage(mira, board), await openBoardPage(jonas, board)];
    await openBoardPage(emil, board);

    for (const [page, count] of [
      [first, 1],
      [second, 0],
    ] as const) {
      await openStart(page);

      await expect(dialog(page)).toContainText('1 person here cannot write', longWait);
      await expect(
        dialog(page).getByRole('button', { name: 'Let everyone edit during this workshop' }),
      ).toHaveCount(count);
    }
  });

  test('WRK-04 AK10: with somebody who may only look should name their number before the start', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = [await signIn('mira'), await signIn('emil')];
    const board = await createBoard(mira, baseURL, 'Only looking');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    const page = await openBoardPage(mira, board);
    const looking = await emil.newPage();
    await looking.goto(`/boards/${board}`);
    await expect(looking.getByText('You can only view this board.')).toBeVisible();

    await openStart(page);

    await expect(dialog(page)).toContainText('1 person here cannot write on this board', longWait);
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
      if (body.includes('rounds.notDone')) await released.promise;
      await route.fulfill({ response, body });
    });
    await showBoard(page, await createBoard(mira, baseURL, 'Late'));
    await openStart(page);
    await dialog(page).getByRole('button', { name: 'Start', exact: true }).click();
    await expect(strip(page)).toContainText('Incognito', longWait);

    released.resolve(undefined);

    await expect(strip(page).getByRole('button', { name: 'Who sees what' })).toBeVisible();
  });
}

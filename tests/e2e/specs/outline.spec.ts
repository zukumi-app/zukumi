import { expect, type Locator, type Page } from '@playwright/test';
import {
  clickObject,
  drawFrame,
  objectOn,
  openBoardPage,
  outOfReach,
  showBoard,
  statusLine,
  tooSmall,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const list = (page: Page): Locator => page.getByRole('complementary', { name: 'List' });
const entry = (page: Page, name: string | RegExp): Locator =>
  list(page).locator('[data-entry]').filter({ hasText: name });
const actions = (page: Page, object: string): Locator =>
  list(page).getByRole('toolbar', { name: `Actions for ${object}` });
const section = (page: Page, title: string): Locator =>
  list(page)
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: title }) });
const field = (page: Page): Locator => list(page).getByRole('textbox');
/** The list is loaded only now, and then takes the focus. */
async function openList(page: Page): Promise<void> {
  await page.getByRole('banner').getByRole('button', { name: 'List', exact: true }).click();
  await expect(list(page).locator('[data-entry]:focus')).toHaveCount(1);
}

/** Which entry has the focus, by its words. */
const focused = (page: Page): Promise<string> =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.innerText ?? '');

/** Moves the selected note with the actions of the list. */
async function moveInto(page: Page, frame: string): Promise<void> {
  await list(page).getByRole('button', { name: 'Move to …' }).click();
  await page.getByRole('radio', { name: 'Into a frame' }).click();
  await selectOption(page, 'Frame', frame);
  await page.getByRole('dialog').getByRole('button', { name: 'Move' }).click();
}

if (needsServer) {
  test('BAR-02 AK4: with the first Tab on a board should offer the list and lead into it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'List');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    await showBoard(page, board);

    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Open as list' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Open as list' })).toBeInViewport();
    await page.keyboard.press('Enter');

    await expect(entry(page, 'Soup')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(list(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open as list' })).toBeFocused();
  });

  for (const right of ['view', 'comment'] as const) {
    test(`BAR-02 AK4: with only the right to ${right} should offer the list with the first Tab`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const aylin = await signIn('aylin');
      const board = await createBoard(mira, baseURL, 'List');
      await writeNotes(await openBoardPage(mira, board), 'Soup');
      await giveRight(mira, baseURL, board, await idOf(aylin), right);
      const page = await openPage(aylin, `/boards/${board}`);
      await expect(objectOn(page, /Soup/)).toBeVisible();

      await page.keyboard.press('Tab');

      await expect(page.getByRole('button', { name: 'Open as list' })).toBeFocused();
      await expect(page.getByRole('button', { name: 'Open as list' })).toBeInViewport();
      await page.keyboard.press('Enter');
      await expect(entry(page, 'Soup')).toBeFocused();
    });
  }

  test('SPR-06 AK3: with a script from right to left should reach everything in the list and the header', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Direction'));
    await writeNotes(page, 'Soup', 'Punch');
    await openList(page);

    await page.evaluate(() => {
      document.documentElement.dir = 'rtl';
    });

    await expect.poll(() => outOfReach(list(page))).toEqual([]);
    expect(await outOfReach(page.getByRole('banner'))).toEqual([]);
    expect(await overflow(page)).toBe(0);
  });

  test('BAR-02 AK2: with a choice on either side should show it on the other', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Both'));
    await writeNotes(page, 'Soup', 'Punch');
    await openList(page);

    await entry(page, 'Soup').click();
    await expect(objectOn(page, 'Note, Straw: Soup')).toHaveAttribute('aria-current', 'true');
    await clickObject(page, 'Note, Straw: Punch');

    await expect(entry(page, 'Punch')).toHaveAttribute('aria-pressed', 'true');
    await expect(entry(page, 'Soup')).toHaveAttribute('aria-pressed', 'false');
  });

  test('BAR-02 AK1, AK2: with the keyboard alone should write, go on and delete, seen by others at once', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Write', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const other = await openBoardPage(aylin, board);
    await openList(other);
    await openList(page);
    await expect(entry(page, 'Punch')).toBeFocused();

    await page.keyboard.press('Home');
    await page.keyboard.press('F2');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(' of the day');
    await expect(entry(other, 'Soup of the day')).toBeVisible();
    await page.keyboard.press('Control+Enter');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('Bread');
    await page.keyboard.press('Escape');
    await expect(entry(page, 'Bread')).toBeFocused();
    await expect(entry(other, 'Bread')).toBeVisible();
    await page.keyboard.press('Delete');

    await expect(entry(other, 'Bread')).toHaveCount(0);
    await expect(list(page).locator('[data-entry]')).toHaveCount(2);
    await expect.poll(() => focused(page)).toMatch(/Soup of the day|Punch/);
  });

  test('BAR-02 AK2: with the same entry pressed twice should select it and take it out again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Twice'));
    await writeNotes(page, 'Soup', 'Punch');
    await openList(page);
    await entry(page, 'Soup').press('Enter');
    await expect(objectOn(page, 'Note, Straw: Soup')).toHaveAttribute('aria-current', 'true');

    await entry(page, 'Soup').press(' ');

    await expect(entry(page, 'Soup')).toHaveAttribute('aria-pressed', 'false');
    await expect(objectOn(page, 'Note, Straw: Soup')).not.toHaveAttribute('aria-current');
  });

  test('BAR-02 AK2: with somebody else deleting the entry in focus should go on with the next, at last with the heading', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Lost', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const other = await openBoardPage(aylin, board);
    await openList(page);
    await page.keyboard.press('Home');
    await expect(entry(page, 'Soup')).toBeFocused();

    await clickObject(other, 'Note, Straw: Soup');
    await other.keyboard.press('Delete');
    await expect(entry(page, 'Punch')).toBeFocused();
    await clickObject(other, 'Note, Straw: Punch');
    await other.keyboard.press('Delete');

    await expect(list(page).getByRole('heading', { name: 'List' })).toBeFocused();
  });

  test('BAR-02 AK2: with somebody else moving the entry in focus should keep the focus on it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Order', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const other = await openBoardPage(aylin, board);
    await openList(page);
    await page.keyboard.press('Home');

    await clickObject(other, 'Note, Straw: Soup');
    for (let step = 0; step < 40; step += 1) await other.keyboard.press('Shift+ArrowDown');

    await expect(list(page).locator('[data-entry]')).toHaveText([/Punch/, /Soup/]);
    await expect(entry(page, 'Soup')).toBeFocused();
  });

  test('BAR-02 AK1, ZUS-05 AK2: with the note deleted while writing should keep the text and delete nothing else', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Interrupted', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const other = await openBoardPage(aylin, board);
    await openList(page);
    await entry(page, 'Soup').press('F2');
    await page.keyboard.type(' of the day');
    await expect(objectOn(other, 'Note, Straw: Soup of the day')).toBeVisible();

    await clickObject(other, 'Note, Straw: Soup of the day');
    await other.keyboard.press('Delete');
    await expect(field(page)).toHaveCount(0);
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Delete');
    await page.keyboard.press(' ');

    await expect(list(page).getByRole('heading', { name: 'List' })).toBeFocused();
    await expect(statusLine(page, 'Something was not saved')).toBeVisible();
    await expect(entry(page, 'Punch')).toHaveAttribute('aria-pressed', 'false');
    await expect(objectOn(other, 'Note, Straw: Punch')).toBeVisible();
  });

  test('BAR-02 AK2: with the note moved past another one while writing should keep the text in one piece', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Past', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const other = await openBoardPage(aylin, board);
    await openList(page);
    await clickObject(other, 'Note, Straw: Soup');
    await entry(page, 'Soup').press('F2');
    await expect(field(page)).toBeFocused();

    const words = ' of the day with bread and butter for everybody who is here';
    await Promise.all([
      page.keyboard.type(words, { delay: 50 }),
      (async () => {
        for (let step = 0; step < 40; step += 1) await other.keyboard.press('Shift+ArrowDown');
      })(),
    ]);

    await expect(list(page).locator('[data-entry]').first()).toContainText('Punch');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveText(`Soup${words}`);
  });

  test('BAR-02 AK2: with the note moved into a frame while writing should go on where it is now', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Moved', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup');
    await drawFrame(page, 200, 120, 'Menu');
    const other = await openBoardPage(aylin, board);
    await openList(page);
    await openList(other);
    await entry(page, 'Soup').press('F2');
    await page.keyboard.type(' of');

    await entry(other, 'Soup').click();
    await moveInto(other, 'Menu');
    await expect(section(page, 'Menu').getByRole('textbox')).toBeFocused();
    await page.keyboard.type(' the day');

    await expect(section(other, 'Menu')).toContainText('Soup of the day');
  });

  test('BAR-01 AK3, WRK-11 AK1: with a presentation should list only what the slide shows', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Slide'));
    await writeNotes(page, 'Aside');
    await drawFrame(page, 200, 120, 'Welcome');
    await openList(page);
    await expect(entry(page, 'Aside')).toBeVisible();

    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Start presentation' }).click();

    await expect(entry(page, 'Aside')).toHaveCount(0);
    await expect(entry(page, 'Welcome')).toHaveCount(1);
  });

  test('BAR-02 AK1, ZFL-05 AK4: with a frame should add a note to it and move another one into it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Move'));
    await writeNotes(page, 'Soup');
    await drawFrame(page, 200, 120, 'Menu');
    await openList(page);
    const menu = section(page, 'Menu');
    await expect(section(page, 'Outside of frames')).toContainText('Soup');

    // The frame is still selected from drawing it, and is smaller than a note.
    await list(page).getByRole('button', { name: 'Add to “Menu”' }).click();
    await page.getByRole('menuitem', { name: 'Note' }).click();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('Bread');
    await page.keyboard.press('Escape');
    await expect(menu).toContainText('Bread');
    await entry(page, 'Soup').click();
    await moveInto(page, 'Menu');

    await expect(menu.locator('[data-entry]')).toHaveText([/Menu/, /Bread|Soup/, /Bread|Soup/]);
    await expect(entry(page, 'Soup')).toBeFocused();
  });

  test('ZFL-02 AK1: with a panel open should show everything beside it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Beside'));
    await writeNotes(page, 'Soup', 'Punch', 'Bread', 'Cake', 'Salad', 'Tea');
    await openList(page);

    await page.getByRole('button', { name: 'Show everything' }).click();

    const free = async () => {
      const panel = await list(page).boundingBox();
      const notes = await Promise.all(
        (await objectOn(page, /^Note/).all()).map((note) => note.boundingBox()),
      );
      return notes.filter((note) => (note?.x ?? NaN) + (note?.width ?? NaN) <= (panel?.x ?? NaN));
    };
    await expect.poll(async () => (await free()).length).toBe(6);
  });

  test('BAR-02 AK1: with the keyboard alone should comment on a note and come back to it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Comment'));
    await writeNotes(page, 'Soup', 'Punch');
    await openList(page);
    const card = page.getByRole('dialog', { name: /comment/i });
    await entry(page, 'Soup').press('Enter');

    await actions(page, 'Note: Soup').getByRole('button', { name: 'Comment' }).press('Enter');
    await expect(card.getByRole('textbox')).toBeFocused();
    await page.keyboard.type('Who cooks?');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(card.getByRole('log')).toContainText('Who cooks?');
    await page.keyboard.press('Escape');

    await expect(card).toHaveCount(0);
    await expect(entry(page, 'Soup')).toBeFocused();
  });

  test('BAR-02 AK1, WRK-07 AK2: with a vote running should give a vote and take it back', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Vote');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const response = await mira.request.post(`/api/boards/${board}/votes`, {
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
    await expect(page.getByRole('region', { name: 'Vote', exact: true })).toBeVisible();
    await openList(page);

    await entry(page, 'Soup').click();
    await actions(page, 'Note: Soup').getByRole('button', { name: 'Give a vote' }).click();
    await expect(entry(page, 'Soup')).toContainText('1 vote from you');
    await actions(page, 'Note: Soup')
      .getByRole('button', { name: 'Take a vote back' })
      .press('Enter');
    await expect(
      actions(page, 'Note: Soup').getByRole('button', { name: 'Take a vote back' }),
    ).toBeFocused();
    await entry(page, 'Soup').press('+');
    await expect(entry(page, 'Soup')).toContainText('1 vote from you');
    await entry(page, 'Soup').press('-');

    await expect(entry(page, 'Soup')).not.toContainText('vote from you');
  });

  test('BAR-02 AK3: with the right to view should read the list without a way to change it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Read');
    await writeNotes(await openBoardPage(mira, board), 'Soup');
    await giveRight(mira, baseURL, board, await idOf(emil), 'view');
    const page = await emil.newPage();
    await page.goto(`/boards/${board}`);

    await openList(page);
    await entry(page, 'Soup').click();

    await expect(actions(page, 'Note: Soup')).toBeVisible();
    await expect(list(page).getByRole('button', { name: /Add|Edit text|Delete|Move/ })).toHaveCount(
      0,
    );
  });

  test('ZFL-15 AK2: without graphics should open the board as a list that can be used', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'No canvas');
    await writeNotes(await openBoardPage(mira, board), 'Soup');
    const page = await mira.newPage();
    await page.addInitScript(() => {
      // Only WebGL can be missing, every browser draws in two dimensions.
      const canvas = HTMLCanvasElement.prototype;
      const getContext = Reflect.get(canvas, 'getContext') as (...values: unknown[]) => unknown;
      Object.defineProperty(canvas, 'getContext', {
        value(this: HTMLCanvasElement, type: string, ...options: unknown[]): unknown {
          return type.startsWith('webgl') ? null : getContext.call(this, type, ...options);
        },
      });
    });

    await page.goto(`/boards/${board}`);
    await entry(page, 'Soup').press('F2');
    await page.keyboard.type(' of the day');
    await page.keyboard.press('Escape');

    await expect(entry(page, 'Soup of the day')).toBeVisible();
    await expect(entry(page, 'Soup of the day')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('the board is open as a list');
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-08 AK1: with the list beside the board in ${colorScheme} should have no violation`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Wide'));
      await writeNotes(page, 'Soup', 'Punch');
      await drawFrame(page, 200, 120, 'Menu');
      await page.emulateMedia({ colorScheme });

      await openList(page);
      await entry(page, 'Soup').click();
      await expect(actions(page, 'Note: Soup')).toBeVisible();

      await expectAccessible(page);
    });
  }

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-08 AK1, BAR-02 AK3: with a phone in ${colorScheme} should offer the list in the toolbar without violation`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Phone'));
      await writeNotes(page, 'Soup', 'Punch');
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width: 390, height: 844 });

      await page
        .getByRole('toolbar', { name: 'Tools' })
        .getByRole('button', { name: 'List' })
        .click();
      await entry(page, 'Soup').click();
      await expect(actions(page, 'Note: Soup')).toBeVisible();

      await expectAccessible(page);
      expect(await overflow(page)).toBe(0);
      expect(await tooSmall(page, 24)).toEqual([]);
    });
  }
}

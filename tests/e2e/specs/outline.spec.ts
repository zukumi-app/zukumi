import { expect } from '@playwright/test';
import { textIn } from '../answers.ts';
import {
  inBoardMenu,
  clickObject,
  drawFrame,
  objectOn,
  openBoardPage,
  outOfReach,
  showBoard,
  tooSmall,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import {
  list,
  entry,
  actions,
  section,
  field,
  openList,
  focused,
  moveInto,
} from '../support/outline.ts';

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
      await giveRight(mira, { baseURL, board, person: await idOf(aylin), right });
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

  test('SPR-03 AK3: with an Arabic board in an English interface should mark the texts as Arabic, from right to left', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const response = await mira.request.post('/api/boards', {
      data: { name: 'Words', language: 'ar' },
      headers: { origin: baseURL ?? '', 'idempotency-key': crypto.randomUUID() },
    });
    const page = await openBoardPage(mira, await textIn(response, 'id'));
    await writeNotes(page, 'حساء', 'Punch');
    await openList(page);

    const [arabic, latin] = [
      list(page).getByText('حساء', { exact: true }),
      list(page).getByText('Punch', { exact: true }),
    ];

    await expect(arabic).toHaveAttribute('lang', 'ar');
    await expect(arabic).toHaveCSS('direction', 'rtl');
    await expect(latin).toHaveAttribute('lang', 'ar');
    await expect(latin).toHaveCSS('direction', 'ltr');
    await expect(entry(page, 'حساء')).toHaveCSS('direction', 'ltr');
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

  test('BAR-02 AK1: with the key for deleting held down should delete one entry only', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Held'));
    await writeNotes(page, 'Soup', 'Punch', 'Bread');
    await openList(page);
    const entries = list(page).locator('[data-entry]');
    await expect(entries).toHaveCount(3);

    await page.keyboard.down('Delete');
    await expect(entries).toHaveCount(2);
    await expect(entries.and(page.locator(':focus'))).toHaveCount(1);
    // While a key is down, every further press counts as a repetition.
    await page.keyboard.down('Delete');
    await page.keyboard.up('Delete');

    await page.keyboard.press('Delete');
    await expect(entries).toHaveCount(1);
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

  test('BAR-01 AK3, WRK-11 AK1: with a presentation should list only what the slide shows', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Slide'));
    await writeNotes(page, 'Aside');
    await drawFrame(page, { x: 200, y: 120, title: 'Welcome' });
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
    await drawFrame(page, { x: 200, y: 120, title: 'Menu' });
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

  test('BAR-02 AK1, Q-08: with the code for it impossible to load should say so instead of dropping what was asked for', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    // Without spare time nothing is there before somebody asks for it.
    await mira.addInitScript(() => {
      globalThis.requestIdleCallback = () => 0;
    });
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Lost code'));
    await writeNotes(page, 'Soup');
    await drawFrame(page, { x: 200, y: 120, title: 'Menu' });
    await openList(page);
    await entry(page, 'Soup').click();
    await list(page).getByRole('button', { name: 'Move to …' }).click();
    await page.getByRole('radio', { name: 'Into a frame' }).click();
    await selectOption(page, 'Frame', 'Menu');
    await page.route('**/_nuxt/*.js', (route) => route.abort());

    await page.getByRole('dialog').getByRole('button', { name: 'Move' }).click();

    await expect(page.getByText('Part of this page could not be loaded.')).toBeVisible();
    await page.unroute('**/_nuxt/*.js');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(section(page, 'Menu')).toContainText('Soup');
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

  test('BAR-02 AK3: with the right to view should read the list without a way to change it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Read');
    await writeNotes(await openBoardPage(mira, board), 'Soup');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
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
      const getContext: unknown = Reflect.get(canvas, 'getContext');
      if (typeof getContext !== 'function') throw new Error('There is no canvas');
      Object.defineProperty(canvas, 'getContext', {
        value(this: HTMLCanvasElement, type: string, ...options: unknown[]): unknown {
          return type.startsWith('webgl')
            ? null
            : Reflect.apply(getContext, this, [type, ...options]);
        },
      });
    });

    await page.goto(`/boards/${board}`);
    await entry(page, 'Soup').press('F2');
    await page.keyboard.type(' of the day');
    await page.keyboard.press('Escape');

    await expect(entry(page, 'Soup of the day')).toBeVisible();
    await expect(entry(page, 'Soup of the day')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('the board opens as a list');
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-08 AK1: with the list beside the board in ${colorScheme} should have no violation`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Wide'));
      await writeNotes(page, 'Soup', 'Punch');
      await drawFrame(page, { x: 200, y: 120, title: 'Menu' });
      await page.emulateMedia({ colorScheme });

      await openList(page);
      await entry(page, 'Soup').click();
      await expect(actions(page, 'Note: Soup')).toBeVisible();

      await expectAccessible(page);
    });
  }

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-08 AK1, BAR-02 AK3: with a phone in ${colorScheme} should offer the list in the menu of the board without violation`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Phone'));
      await writeNotes(page, 'Soup', 'Punch');
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width: 390, height: 844 });

      await (await inBoardMenu(page, 'Open as list')).click();
      await entry(page, 'Soup').click();
      await expect(actions(page, 'Note: Soup')).toBeVisible();

      await expectAccessible(page);
      expect(await overflow(page)).toBe(0);
      expect(await tooSmall(page, 24)).toEqual([]);
    });
  }
}

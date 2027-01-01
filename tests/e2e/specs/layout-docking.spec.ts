import { expect } from '@playwright/test';
import {
  centerOf,
  clickObject,
  expectAt,
  leaveFirstNote,
  objectOn,
  openBoardPage,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import {
  sides,
  collisions,
  tools,
  opposite,
  boxOf,
  sideOf,
  edgeOf,
  turnAround,
} from '../support/layout.ts';
import { toggleInView } from '../support/view-menu.ts';

if (needsServer) {
  test('SPR-06 AK3: with a script from right to left should move along the toolbar the way the arrows point', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Layout'));
    await leaveFirstNote(page);
    await turnAround(page);
    const note = tools(page).getByRole('button', { name: 'Note' });
    const text = tools(page).getByRole('button', { name: 'Text', exact: true });
    await note.focus();

    await page.keyboard.press('ArrowLeft');
    await expect(text).toBeFocused();
    expect((await boxOf(text)).x).toBeLessThan((await boxOf(note)).x);

    await page.keyboard.press('ArrowRight');
    await expect(note).toBeFocused();
  });

  test('PER-02 AK1: with the handle dragged to each edge should dock the toolbar there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 1240, height: 800 });
    await ownPreferences(page, {});
    await showBoard(page, await createBoard(mira, baseURL, 'Layout'));

    for (const [side, x, y] of [
      ['left', 30, 430],
      ['right', 1210, 430],
      ['top', 620, 90],
      ['bottom', 620, 780],
    ] as const) {
      const from = await centerOf(page.getByRole('button', { name: 'Move the toolbar' }));
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(620, 400, { steps: 4 });
      await page.mouse.move(x, y, { steps: 4 });
      await page.mouse.up();
      await expect.poll(() => edgeOf(page), side).toBe(side);
    }
  });

  test('PER-02 AK1: with the handle let go outside the window should not go on following the pointer', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, {});
    await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
    const from = await centerOf(page.getByRole('button', { name: 'Move the toolbar' }));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(600, 330, { steps: 4 });
    const places = page.locator('.target');
    await expect(places).toHaveCount(4);

    // What the page hears when the pointer comes back: a movement without a pressed button.
    await page.evaluate(() => {
      dispatchEvent(new PointerEvent('pointermove', { clientX: 20, clientY: 330, buttons: 0 }));
    });

    await expect(places).toHaveCount(0);
    expect(await edgeOf(page)).toBe('bottom');
  });

  test('PER-02 AK1: with the arrow keys should reach the handle beside the first tool', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Layout'));
    await tools(page).getByRole('button', { name: 'Select' }).focus();

    await page.keyboard.press('ArrowLeft');

    await expect(page.getByRole('button', { name: 'Move the toolbar' })).toBeFocused();
  });

  test('PER-02 AK1, BAR-03 AK1: with each side chosen in the menu of the handle should move the toolbar there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, {});
    await showBoard(page, await createBoard(mira, baseURL, 'Layout'));

    for (const [name, side] of [
      ['Top', 'top'],
      ['Right', 'right'],
      ['Left', 'left'],
      ['Bottom', 'bottom'],
    ] as const) {
      await page.getByRole('button', { name: 'Move the toolbar' }).press('Enter');
      await page.getByRole('menuitemcheckbox', { name }).press('Enter');
      await expect.poll(() => edgeOf(page), name).toBe(side);
    }
  });

  for (const toolbarSide of sides) {
    test(`PER-02 AK3: with the toolbar ${toolbarSide} should open shapes and names next to it`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolbarSide, toolbarLabels: 'never' });
      await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
      // A tooltip goes as soon as the focus moves.
      await leaveFirstNote(page);
      const bar = await boxOf(tools(page));
      const shape = tools(page).getByRole('button', { name: 'Shape' });

      await shape.hover();
      const name = page.getByRole('tooltip');
      await expect(name).toContainText('Shape');
      expect(sideOf(await boxOf(shape), await boxOf(name))).toBe(opposite[toolbarSide]);
      await shape.click();

      const shapes = await boxOf(page.getByRole('group', { name: 'Choose a shape' }));
      expect(sideOf(bar, shapes)).toBe(opposite[toolbarSide]);
    });

    test(`PER-02 AK3: with a note dragged out of the toolbar ${toolbarSide} should put it on the board`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolbarSide });
      await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
      await leaveFirstNote(page);
      const from = await centerOf(tools(page).getByRole('button', { name: 'Note' }));

      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(600, 330, { steps: 8 });
      await page.mouse.up();

      await expect(writingField(page)).toBeFocused();
      await page.keyboard.type('Dropped');
      await page.keyboard.press('Escape');
      await expectAt(objectOn(page, 'Note, Straw: Dropped'), 600, 330);
    });

    test(`SPR-06 AK3: with a script from right to left and the toolbar ${toolbarSide} should keep it at that side of the screen`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolbarSide, level: 'advanced' });
      await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
      const before = await boxOf(tools(page));

      await turnAround(page);

      await expect(tools(page)).toHaveCSS('direction', 'rtl');
      const after = await boxOf(tools(page));
      expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
      await expect.poll(() => collisions(page)).toEqual([]);
    });

    test(`SPR-06 AK3: with a script from right to left and the toolbar ${toolbarSide} should open shapes next to it on the screen`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolbarSide });
      await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
      await leaveFirstNote(page);
      await turnAround(page);

      await tools(page).getByRole('button', { name: 'Shape' }).press('Enter');

      const shapes = page.getByRole('group', { name: 'Choose a shape' });
      await expect(shapes.locator(':focus')).toBeInViewport({ ratio: 1 });
      expect(sideOf(await boxOf(tools(page)), await boxOf(shapes))).toBe(opposite[toolbarSide]);
    });

    test(`PER-02 AK2: with the toolbar ${toolbarSide}, map, panel and a selected note should cover nothing`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolbarSide, level: 'advanced' });
      await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
      await writeNotes(page, 'One');
      await toggleInView(page, 'Overview map');
      await expect(page.getByRole('img', { name: /^Overview map/ })).toBeVisible();
      await toggleInView(page, 'Frames');
      await expect(page.locator('[data-area=panel]')).toBeVisible();

      await clickObject(page, 'Note, Straw: One');

      await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
      await expect.poll(() => collisions(page)).toEqual([]);
    });
  }
}

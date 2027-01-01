import { expect, type Page } from '@playwright/test';
import {
  clickObject,
  drawFrame,
  expectAt,
  objectOn,
  openBoardPage,
  settledCenterOf,
  showUnitsAsPixels,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { phoneView } from '../support/narrow.ts';
import { openColors } from '../support/colors.ts';

const hint = 'Choose the objects one after the other.';

const selectionBar = (page: Page) => page.getByRole('toolbar', { name: 'Selected objects' });

async function chooseInMenu(page: Page, name: string, role: 'menuitem' | 'menuitemcheckbox') {
  await selectionBar(page).getByRole('button', { name: 'More' }).click();
  await page.getByRole(role, { name }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
}

if (needsServer) {
  test('ZFL-04 AK2: with "Select several" chosen should add every clicked note to the selection', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Several'));
    await writeNotes(page, 'One', 'Two', 'Three');
    await chooseInMenu(page, 'Select several', 'menuitemcheckbox');
    await expect(page.getByText(hint)).toBeVisible();

    await clickObject(page, 'Note, Straw: One');
    await clickObject(page, 'Note, Straw: Two');

    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('3 objects deleted.')).toBeVisible();
    await expect(objectOn(page, /^Note/)).toHaveCount(0);
  });

  test('Q-08: with the first note selected after another object should show its bar complete at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'At once');
    const before = await openBoardPage(mira, board);
    await writeNotes(before, 'One');
    await drawFrame(before, { x: 60, y: 120, title: 'Two' });
    const page = await openBoardPage(mira, board);
    await objectOn(page, 'Frame: Two').focus();
    await page.keyboard.press('Space');
    await expect(selectionBar(page)).toBeVisible();
    const seen = await page.evaluateHandle(() => {
      const states: string[][] = [];
      new MutationObserver(() => {
        const buttons = document.querySelectorAll('[data-area="selection"] button');
        states.push([...buttons].map((button) => button.getAttribute('aria-label') ?? ''));
      }).observe(document.body, { subtree: true, childList: true });
      return states;
    });

    await clickObject(page, 'Note, Straw: One');

    await expect(selectionBar(page).getByRole('button', { name: 'React' })).toBeVisible();
    const ofNote = (await seen.jsonValue()).filter((labels) => labels.includes('Colour'));
    expect(ofNote.length).toBeGreaterThan(0);
    for (const labels of ofNote) {
      expect(labels).toEqual(expect.arrayContaining(['Labels', 'React']));
    }
  });

  test('ZFL-04 AK2: with "Done" clicked should select a single note again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Several'));
    await writeNotes(page, 'One', 'Two', 'Three');
    await chooseInMenu(page, 'Select several', 'menuitemcheckbox');
    await clickObject(page, 'Note, Straw: One');

    await page.getByRole('button', { name: 'Done' }).filter({ visible: true }).click();

    await expect(page.getByText(hint)).toHaveCount(0);
    await clickObject(page, 'Note, Straw: Two');
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('1 object deleted.')).toBeVisible();
  });

  test('ZFL-04 AK2: with Escape pressed should end the mode and keep the selection', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Several'));
    await writeNotes(page, 'One', 'Two');
    await chooseInMenu(page, 'Select several', 'menuitemcheckbox');
    await clickObject(page, 'Note, Straw: One');

    await page.keyboard.press('Escape');

    await expect(page.getByText(hint)).toHaveCount(0);
    await page.keyboard.press('Delete');
    await expect(page.getByText('2 objects deleted.')).toBeVisible();
  });

  for (const way of ['the bar', 'the menu'] as const) {
    test(`ZFL-08 AK8: with two notes selected should group them from ${way}, take them apart there and undo each in one step`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Together'));
      await writeNotes(page, 'One', 'Two');
      const chosen = page.locator('[data-area=canvas] [role=group][aria-current=true]');
      const press = async (name: 'Group' | 'Ungroup'): Promise<void> => {
        if (way === 'the bar') {
          await selectionBar(page).getByRole('button', { name, exact: true }).click();
          return;
        }
        await page.keyboard.press('Shift+F10');
        const entry = page.getByRole('menu').getByRole('menuitem').first();
        await expect(entry).toContainText(new RegExp(`^${name}`));
        await entry.click();
      };
      const chooseOne = async (): Promise<void> => {
        await page.mouse.click(60, 600);
        await expect(chosen).toHaveCount(0);
        await clickObject(page, 'Note, Straw: One');
      };
      await page.keyboard.press('ControlOrMeta+a');
      await expect(chosen).toHaveCount(2);

      await press('Group');

      await chooseOne();
      await expect(chosen).toHaveCount(2);
      await press('Ungroup');
      await chooseOne();
      await expect(chosen).toHaveCount(1);
      await page.keyboard.press('ControlOrMeta+z');
      await chooseOne();
      await expect(chosen).toHaveCount(2);
      await page.keyboard.press('ControlOrMeta+z');
      await chooseOne();
      await expect(chosen).toHaveCount(1);
    });
  }

  test('ZFL-08 AK8, BAR-06 AK3: with 320 px should offer grouping without hiding the colours', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Small');
    await writeNotes(await openBoardPage(mira, board), 'One', 'Two');
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 320, height: 640 },
    });
    const page = await openBoardPage(phone, board);
    await expect(objectOn(page, /^Note/)).toHaveCount(2);
    await page.keyboard.press('ControlOrMeta+a');

    await expect(selectionBar(page).getByRole('button', { name: 'Group' })).toBeInViewport();
    // A tap in the middle has to reach the colour, not a button on top of it.
    await selectionBar(page)
      .getByRole('button', { name: 'Colour', exact: true })
      .tap({ trial: true });
    expect(await overflow(page)).toBe(0);
    await phone.close();
  });

  test('BAR-07 AK1: with a touch screen should give the whole of a colour to that colour', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Colours');
    await writeNotes(await openBoardPage(mira, board), 'One');
    const tablet = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 1280, height: 800 },
    });
    const page = await openBoardPage(tablet, board);
    await clickObject(page, 'Note, Straw: One');
    const panel = await openColors(selectionBar(page));
    const straw = panel.getByRole('button', { name: 'Straw' });
    const colours = panel.getByRole('group', { name: 'Colour' }).getByRole('button');

    const touched = await colours.evaluateAll((buttons) =>
      buttons.map((button) => {
        const { left, right, top, height } = button.getBoundingClientRect();
        return [left + 1, right - 1].map((x) =>
          document
            .elementFromPoint(x, top + height / 2)
            ?.closest('button')
            ?.getAttribute('aria-label'),
        );
      }),
    );

    const names = await colours.evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute('aria-label')),
    );
    expect(names.length).toBeGreaterThan(1);
    expect(touched).toEqual(names.map((name) => [name, name]));
    expect((await straw.boundingBox())?.width).toBe(44);
    await tablet.close();
  });

  test('ZFL-08 AK8: with one note selected should offer no grouping', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Alone'));
    await writeNotes(page, 'One');
    await clickObject(page, 'Note, Straw: One');
    await expect(selectionBar(page).getByRole('button', { name: 'Delete' })).toBeVisible();

    await expect(selectionBar(page).getByRole('button', { name: /group/i })).toHaveCount(0);
  });

  test('ZFL-04 AK2: with a phone should offer several objects without dragging or scrolling sideways', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Several');
    await writeNotes(await openBoardPage(mira, board), 'One', 'Two');
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      isMobile: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 844 },
    });
    const page = await openBoardPage(phone, board);
    await phoneView(page).tap();
    await page.getByRole('menuitem', { name: 'Show everything' }).tap();
    const note = objectOn(page, 'Note, Straw: One');
    // Two of them fit side by side. The elements follow the drawing when nothing else is to be done.
    await expect.poll(async () => (await note.boundingBox())?.width ?? 200).toBeLessThan(190);
    const one = await settledCenterOf(note);
    await page.touchscreen.tap(one.x, one.y);
    await selectionBar(page).getByRole('button', { name: 'More' }).tap();
    await page.getByRole('menuitemcheckbox', { name: 'Select several' }).tap();
    await expect(page.getByText(hint)).toBeVisible();

    const two = await settledCenterOf(objectOn(page, 'Note, Straw: Two'));
    await page.touchscreen.tap(two.x, two.y);

    expect(await overflow(page)).toBe(0);
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Delete' }).tap();
    await expect(page.getByText('2 objects deleted.')).toBeVisible();
    await phone.close();
  });

  test('BAR-03 AK1: with one note after the other clicked with the right button should keep each menu open', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Menus'));
    await writeNotes(page, 'One', 'Two', 'Three');
    const places = await Promise.all(
      ['One', 'Two'].map((name) => settledCenterOf(objectOn(page, `Note, Straw: ${name}`))),
    );
    const menu = page.getByRole('menu');
    for (const { x, y } of places) {
      await page.mouse.click(x, y, { button: 'right' });
      await expect(menu).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }
    const [{ x, y } = { x: 0, y: 0 }] = places;

    await page.mouse.click(x, y, { button: 'right' });

    await expect(menu).toBeVisible();
    // The selected note must not take the focus out of the menu again.
    await page.keyboard.press('ArrowDown');
    await expect(menu.locator(':focus')).toHaveCount(1);
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(objectOn(page, 'Note, Straw: One')).toHaveCount(0);
  });

  test('OBJ-14 AK3: with a second click on the selected note should still write what is typed next', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Twice'));
    await writeNotes(page, 'One', 'Two');
    await page.keyboard.press('Escape');
    await clickObject(page, 'Note, Straw: One');
    await expect(page.locator('[data-waiting]')).toBeFocused();

    // Two clicks shortly after each other would open the text.
    await page.waitForFunction(
      (since) => performance.now() - since > 600,
      await page.evaluate(() => performance.now()),
    );
    await clickObject(page, 'Note, Straw: One');
    await page.keyboard.type('!');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, /^Note, Straw: One!/)).toHaveCount(1);
  });

  test('BAR-03 AK1: with a right click close to the lower edge should still show the whole menu', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Low'));
    await page.setViewportSize({ width: 1280, height: 800 });
    await writeNotes(page, 'One');
    const { x, y } = await settledCenterOf(objectOn(page, 'Note, Straw: One'));

    await page.mouse.click(x, y + 60, { button: 'right' });

    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem').last()).toBeInViewport({ ratio: 1 });
    await expect(menu.getByRole('menuitem').first()).toBeInViewport({ ratio: 1 });
  });

  test('ZFL-05 AK4: with a position entered should move the note there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Position'));
    await writeNotes(page, 'One');
    await showUnitsAsPixels(page);
    const start = await settledCenterOf(objectOn(page, 'Note, Straw: One'));
    await chooseInMenu(page, 'Move to …', 'menuitem');
    // The only object of a board has nothing it could lie next to.
    await expect(page.getByRole('radio', { name: 'Position' })).toBeChecked();
    const [x, y] = [page.getByLabel('X (left edge)'), page.getByLabel('Y (upper edge)')];
    await x.fill(String(Number(await x.inputValue()) - 160));
    await y.fill(String(Number(await y.inputValue()) + 60));

    await y.press('Enter');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expectAt(objectOn(page, 'Note, Straw: One'), start.x - 160, start.y + 60);
  });

  test('ZFL-05 AK4: with a position far away should show the note at its new place', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Position'));
    await writeNotes(page, 'One', 'Two');
    await chooseInMenu(page, 'Move to …', 'menuitem');
    await page.getByRole('radio', { name: 'Position' }).click();
    await page.getByLabel('X (left edge)').fill('9000');
    await expectAccessible(page);

    await page.getByRole('button', { name: 'Move', exact: true }).click();

    await expect(objectOn(page, 'Note, Straw: Two')).toBeInViewport({ ratio: 1 });
    await expect(objectOn(page, 'Note, Straw: One')).not.toBeInViewport();
  });
}

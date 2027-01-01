import { expect, type Page } from '@playwright/test';
import {
  clickObject,
  drawFrame,
  leaveFirstNote,
  objectOn,
  openBoardPage,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, giveRight, idOf, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const searchField = (page: Page) => page.getByRole('combobox', { name: 'Search for a command' });

/** The middle of the board, without anything that floats above it. */
async function paperOn(page: Page): Promise<Buffer> {
  // A page in the background does not draw.
  await page.bringToFront();
  return page.screenshot({ clip: { x: 400, y: 150, width: 480, height: 420 } });
}

/** While a text is open the same keys belong to its links. */
async function openPalette(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+k');
  await expect(searchField(page)).toBeFocused();
}

/** What the bar can do with an object on every level. The options for its look depend on the level. */
const inEveryBar = new Set(['Assign to …', 'Connect', 'Lock', 'Delete', 'More']);

/** All commands of the bar and the menu for an object, whether or not they stand behind "More". */
async function offersFor(page: Page, name: RegExp): Promise<string[]> {
  await page.bringToFront();
  await objectOn(page, name).focus();
  await page.keyboard.press('Space');
  const bar = page.getByRole('toolbar', { name: 'Selected objects' });
  await expect(bar).toBeVisible();
  const buttons = await bar
    .getByRole('button')
    .evaluateAll((all) => all.map((button) => button.getAttribute('aria-label') ?? ''));
  await bar.getByRole('button', { name: 'More', exact: true }).click();
  const menu = page.getByRole('menu').first();
  const entries = menu.getByRole('menuitem');
  await expect(entries.first()).toBeVisible();
  const names: string[] = [];
  for (const entry of await entries.all()) {
    if ((await entry.getAttribute('aria-haspopup')) === null) {
      names.push(await entry.innerText());
      continue;
    }
    await entry.click();
    const within = page.locator(`[id="${(await entry.getAttribute('aria-controls')) ?? ''}"]`);
    await expect(within).toBeVisible();
    names.push(...(await within.getByRole('menuitem').allTextContents()));
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  return [
    ...buttons.filter((button) => inEveryBar.has(button)),
    ...names.map((item) => item.trim()),
  ].toSorted();
}

if (needsServer) {
  test('PER-11 AK1, AK3: with a command found by its name should carry it out', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Commands'));
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');
    await clickObject(page, 'Note, Straw: One');
    await openPalette(page);

    await searchField(page).fill('duplic');
    await page.keyboard.press('Enter');

    await expect(objectOn(page, 'Note, Straw: One')).toHaveCount(2);
    await expect(searchField(page)).toHaveCount(0);
  });

  test('PER-11 AK2: with a board that may only be read should not offer to change it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const emil = await signIn('emil');
    const board = await createBoard(mira, baseURL, 'Commands');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    const page = await openPage(emil, `/boards/${board}`);
    await expect(page.getByRole('toolbar', { name: 'View' })).toBeVisible();
    await openPalette(page);

    await searchField(page).fill('e');

    await expect(page.getByRole('option', { name: 'Show everything' })).toBeVisible();
    await expect(page.getByRole('option', { name: 'Note', exact: true })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Delete' })).toHaveCount(0);
  });

  test('PER-11 AK3: with the caret in a text should leave the keys to the link', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Commands'));
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('One');

    await page.keyboard.press('ControlOrMeta+k');

    await expect(searchField(page)).toHaveCount(0);
  });

  test('BAR-08 AK1: with the search for commands open should have no violation', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Commands'));
    await leaveFirstNote(page);

    await openPalette(page);

    await expectAccessible(page, true);
  });

  test('NOT-14: with 3D notes switched on should show them at once, after reloading and only here', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Paper', aylin);
    const page = await mira.newPage();
    await ownPreferences(page, { notePaper: 'flat' });
    await showBoard(page, board);
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');
    const other = await aylin.newPage();
    await ownPreferences(other, { notePaper: 'flat' });
    await showBoard(other, board);
    await expect(objectOn(other, 'Note, Straw: One')).toHaveCount(1);
    const [flat, flatOfOther] = [await paperOn(page), await paperOn(other)];
    await page.bringToFront();
    await openPalette(page);

    await searchField(page).fill('3D notes');
    await page.keyboard.press('Enter');

    await expect(searchField(page)).toHaveCount(0);
    await expect.poll(async () => flat.equals(await paperOn(page))).toBe(false);
    expect(flatOfOther.equals(await paperOn(other))).toBe(true);
    await page.bringToFront();
    await page.reload();
    await expect(objectOn(page, 'Note, Straw: One')).toHaveCount(1);
    await openPalette(page);
    await searchField(page).fill('3D notes');
    await expect(page.getByRole('option', { name: /^3D notes/ })).toContainText('On');
  });

  test('NOT-14 AK1: with 3D notes switched on in the view of the board should show them at once and only here', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Paper', aylin);
    const page = await mira.newPage();
    await ownPreferences(page, { notePaper: 'flat' });
    await showBoard(page, board);
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');
    const other = await aylin.newPage();
    await ownPreferences(other, { notePaper: 'flat' });
    await showBoard(other, board);
    await expect(objectOn(other, 'Note, Straw: One')).toHaveCount(1);
    const [flat, flatOfOther] = [await paperOn(page), await paperOn(other)];
    await page.bringToFront();
    const menu = page
      .getByRole('toolbar', { name: 'View' })
      .getByRole('button', { name: /more options$/ });
    const paper = page.getByRole('menuitemcheckbox', { name: '3D notes' });
    await menu.click();
    await expect(paper).not.toBeChecked();

    await paper.click();

    await expect(paper).toHaveCount(0);
    await expect.poll(async () => flat.equals(await paperOn(page))).toBe(false);
    expect(flatOfOther.equals(await paperOn(other))).toBe(true);
    await page.bringToFront();
    await menu.click();
    await expect(paper).toBeChecked();
    await expectAccessible(page, true);
  });

  test('NOT-14 AK4: with 3D notes switched on should keep size, line breaks and where a click hits', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { notePaper: 'flat' });
    await showBoard(page, await createBoard(mira, baseURL, 'Paper'));
    await writeNotes(page, 'The ladder is back and the garden is open again');
    const note = objectOn(page, /^Note, Straw: The ladder/);
    const bar = page.getByRole('toolbar', { name: 'Selected objects' });

    /** The note, every line of its text, and what clicks at its free corners choose. */
    async function measured() {
      await page.keyboard.press('Escape');
      await expect(bar).toHaveCount(0);
      const box = await note.boundingBox();
      if (box === null) throw new Error('The note is not visible');
      const [right, bottom] = [box.x + box.width, box.y + box.height];
      // These are the corners that bend, and their shadow falls beside them.
      for (const y of [box.y + 4, bottom - 4]) {
        await page.mouse.click(right - 4, y);
        await expect(bar).toBeVisible();
        await page.mouse.click(right + 20, y);
        await expect(bar).toHaveCount(0);
      }
      await clickObject(page, /^Note, Straw: The ladder/);
      await page.keyboard.press('Enter');
      await expect(writingField(page)).toBeFocused();
      const lines = await writingField(page)
        .locator('.run, .line-end')
        .evaluateAll((parts) =>
          parts.map((part) => {
            const { x, y, width, height } = part.getBoundingClientRect();
            return [part.textContent, x, y, width, height];
          }),
        );
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(bar).toHaveCount(0);
      return { box, lines };
    }

    const flat = await measured();
    const picture = await paperOn(page);
    await openPalette(page);
    await searchField(page).fill('3D notes');
    await page.keyboard.press('Enter');
    await expect(searchField(page)).toHaveCount(0);
    await expect.poll(async () => picture.equals(await paperOn(page))).toBe(false);

    expect(flat.lines).toHaveLength(4);
    expect(await measured()).toEqual(flat);
  });

  test('PER-05 AK1, ZFL-12 AK3: with own keys for a tool should use and show them', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Keys');
    const page = await mira.newPage();
    const chord = { key: 'j', mod: false, shift: false, alt: false };
    await ownPreferences(page, { shortcuts: { note: chord } });
    await showBoard(page, board);
    await leaveFirstNote(page);

    await page.keyboard.press('j');

    const tool = page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Note' });
    await expect(tool).toHaveAttribute('aria-pressed', 'true');
    await expect(tool).toHaveAttribute('aria-keyshortcuts', 'J');
  });

  for (const level of ['simple', 'advanced']) {
    test(`PER-03 AK3, OBJ-14 AK5: with the level "${level}" should offer every command for what is on the board`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Levels');
      const expert = await mira.newPage();
      await ownPreferences(expert, { level: 'expert' });
      await showBoard(expert, board);
      await writeNotes(expert, 'One');
      await drawFrame(expert, { x: 60, y: 120, title: 'Two' });
      await expert.keyboard.press('Escape');
      await expert.keyboard.press('o');
      await expert.mouse.click(1000, 200);
      await expert.keyboard.press('Escape');
      await expert.getByRole('button', { name: 'Insert more' }).click();
      await expert.getByRole('button', { name: 'Table', exact: true }).click();
      await expect(objectOn(expert, /^Table/)).toBeVisible();
      await expert.keyboard.press('Escape');
      const page = await mira.newPage();
      await ownPreferences(page, { level });
      await showBoard(page, board);

      for (const name of [/^Note/, /^Frame/, /^Ellipse/, /^Table/]) {
        const [all, offered] = [await offersFor(expert, name), await offersFor(page, name)];

        expect(all).toContain('Copy style');
        expect(offered).toEqual(all);
      }
    });
  }

  test('PER-03 AK5: with a higher level suggested once should remember it on every device', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { level: 'simple', levelHintShown: false });
    await showBoard(page, await createBoard(mira, baseURL, 'Levels'));
    await writeNotes(page, 'One');
    await clickObject(page, 'Note, Straw: One');
    const hint = page.getByText('A higher level shows these commands directly.');
    const useMore = async () => {
      await page.keyboard.press('Shift+F10');
      await page.getByRole('menuitem', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Copy style' }).click();
      await expect(page.getByRole('menu')).toHaveCount(0);
    };
    await useMore();
    await useMore();
    await expect(hint).toHaveCount(0);
    await useMore();
    await expect(hint).toBeVisible();

    // What another device knows: the account, but not how often something was used here.
    await page.evaluate(() => {
      const counts = Object.keys(localStorage).filter((key) => key.startsWith('zukumi-more-used'));
      for (const key of counts) localStorage.removeItem(key);
    });
    await page.reload();
    await clickObject(page, 'Note, Straw: One');
    for (let use = 0; use < 4; use += 1) await useMore();

    await expect(hint).toHaveCount(0);
  });

  test('PER-03: with the simple level should keep further commands behind "More"', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Levels'));
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');
    await clickObject(page, 'Note, Straw: One');
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Copy style' })).toHaveCount(0);

    await page.getByRole('menuitem', { name: 'More' }).click();

    await expect(page.getByRole('menuitem', { name: 'Copy style' })).toBeVisible();
  });
}

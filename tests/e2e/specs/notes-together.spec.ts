import { expect, type Page } from '@playwright/test';
import {
  chooseWithin,
  clickObject,
  drawFrame,
  fixChance,
  objectOn,
  openBoardPage,
  openBoardSettings,
  settledCenterOf,
  tooSmall,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { chooseColor } from '../support/colors.ts';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selected objects' });
const panel = (page: Page, name: string) => page.getByRole('dialog', { name });

async function selectAll(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+a');
  await expect(bar(page)).toBeVisible();
}

/** In a single leap of the pointer, across what lies between. */
async function openFromMenu(page: Page, name: string): Promise<void> {
  await bar(page).getByRole('button', { name: 'More' }).click();
  await chooseWithin(page, 'Arrange', name);
}

async function openDealing(page: Page): Promise<void> {
  await bar(page).getByRole('button', { name: 'More' }).click();
  await chooseWithin(page, 'More', 'Deal notes');
}

if (needsServer) {
  test('NOT-08 AK1: with a label added should offer it for the next note', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Labels'));
    await writeNotes(page, 'Salad', 'Bread');
    await bar(page).getByRole('button', { name: 'Labels' }).click();
    await page.getByLabel('New label').fill('Food');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Remove the label “Food”' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.keyboard.press('Escape');
    await selectAll(page);
    await bar(page).getByRole('button', { name: 'Labels' }).click();
    await page.getByLabel('New label').fill('fo');
    await page.getByRole('button', { name: 'Food', exact: true }).click();

    await expect(page.getByRole('button', { name: 'Remove the label “Food”' })).toBeVisible();
    await expectAccessible(page, true);
  });

  test('OBJ-09: with several cards selected should label all of them, as notes do', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Card labels'));
    await writeNotes(page, 'Salad');
    for (const title of ['Buy seeds', 'Paint']) {
      await page.getByRole('button', { name: 'Insert more' }).click();
      await page.getByRole('button', { name: 'Card', exact: true }).click();
      await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
      await page.keyboard.type(title);
      await page.keyboard.press('Escape');
    }
    await clickObject(page, /^Card, White: Buy seeds/);
    await page.keyboard.down('Shift');
    await clickObject(page, /^Card, White: Paint/);
    await page.keyboard.up('Shift');

    await bar(page).getByRole('button', { name: 'Labels' }).click();
    await page.getByLabel('New label').fill('Garden');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Remove the label “Garden”' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await clickObject(page, /^Card, White: Buy seeds/);
    await bar(page).getByRole('button', { name: 'Labels' }).click();
    await expect(page.getByRole('button', { name: 'Remove the label “Garden”' })).toBeVisible();
    await expectAccessible(page, true);
  });

  test('NOT-08 AK2: with a reaction should show everybody the number, and the names on request', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Reactions', jonas);
    const first = await openBoardPage(mira, board);
    await writeNotes(first, 'Lanterns');
    const second = await openBoardPage(jonas, board);

    await selectAll(second);
    await bar(second).getByRole('button', { name: 'React' }).click();
    await second.getByRole('button', { name: 'Heart' }).click();

    await expect(first.getByText('❤️ 1')).toBeVisible();
    await bar(first).getByRole('button', { name: 'React' }).click();
    await first.getByRole('button', { name: 'Who has reacted?' }).click();
    await expect(first.getByText(/^Heart: Jonas/)).toBeVisible();
    await expectAccessible(first, true);
  });

  test('NOT-11 AK1, AK2: with notes sorted by colour should preview columns and take one step to undo', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Sorting'));
    await writeNotes(page, 'Salad', 'Bread', 'Lights');
    await chooseColor(bar(page), 'Mint');
    await page.keyboard.press('Escape');
    await selectAll(page);

    await openFromMenu(page, 'Sort notes');
    await expect(panel(page, 'Sort notes')).toContainText('3 notes in 2 columns');
    await expect(objectOn(page, /^Frame/)).toHaveCount(0);
    await expectAccessible(page);
    await panel(page, 'Sort notes').getByRole('button', { name: 'Apply' }).click();

    await expect(objectOn(page, 'Frame: Straw')).toHaveCount(1);
    await expect(objectOn(page, 'Frame: Mint')).toHaveCount(1);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(objectOn(page, /^Frame/)).toHaveCount(0);
  });

  test('NOT-11 AK2: with notes sorted by person should say that names will stand on the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'By person'));
    await writeNotes(page, 'Salad', 'Bread');
    await selectAll(page);
    await openFromMenu(page, 'Sort notes');

    await panel(page, 'Sort notes').getByRole('radio', { name: 'Person' }).click();

    await expect(panel(page, 'Sort notes')).toContainText('The names will then stand on the board');
    await expectAccessible(page);
  });

  test('NOT-11 AK1: with the title of a column written anew should show it instead of the name', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Column title'));
    await writeNotes(page, 'Salad', 'Bread');
    await selectAll(page);
    await openFromMenu(page, 'Sort notes');
    await panel(page, 'Sort notes').getByRole('radio', { name: 'Person' }).click();
    await panel(page, 'Sort notes').getByRole('button', { name: 'Apply' }).click();
    const column = objectOn(page, /^Frame: Mira/);
    const { x, y } = await settledCenterOf(column);
    const { width = 0 } = (await column.boundingBox()) ?? {};
    await page.keyboard.press('Escape');
    // Only its edge and its title belong to the frame itself.
    await page.mouse.click(x - width / 2, y);
    await page.keyboard.press('Enter');
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Cold dishes');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Frame: Cold dishes')).toHaveCount(1);
    await expect(column).toHaveCount(0);
  });

  test('NOT-11 AK3: with names switched off should not offer to sort by person', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'No names'));
    await writeNotes(page, 'Salad', 'Bread');
    const settings = await openBoardSettings(page);
    await settings.getByRole('radio', { name: 'Never' }).click();
    await page.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);
    await expect(objectOn(page, /^Note, Straw: Salad$/)).toBeVisible();

    await page.keyboard.press('Escape');
    await selectAll(page);
    await openFromMenu(page, 'Sort notes');

    await expect(panel(page, 'Sort notes').getByRole('radio', { name: 'Colour' })).toBeVisible();
    await expect(panel(page, 'Sort notes').getByRole('radio', { name: 'Person' })).toHaveCount(0);
  });

  test('NOT-11 AK2: with Escape should leave everything as it was', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Given up'));
    await writeNotes(page, 'Red lights', 'Green lights');
    await selectAll(page);
    await openFromMenu(page, 'Sort notes');
    await page.getByRole('radio', { name: /^Words in common/ }).click();
    await expect(panel(page, 'Sort notes')).toContainText('same column');

    await page.keyboard.press('Escape');

    await expect(panel(page, 'Sort notes')).toHaveCount(0);
    await expect(objectOn(page, /^Frame/)).toHaveCount(0);
  });

  test('NOT-12 AK1, AK2: with notes dealt should name the number for each person', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Dealing', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'One', 'Two', 'Three', 'Four');
    await openBoardPage(jonas, board);
    await selectAll(page);

    await openDealing(page);

    await expect(panel(page, 'Deal notes').getByText('2 notes')).toHaveCount(2);
    await panel(page, 'Deal notes').getByRole('button', { name: 'Shuffle again' }).click();
    await expect(panel(page, 'Deal notes').getByText('2 notes')).toHaveCount(2);
    await panel(page, 'Deal notes').getByRole('button', { name: 'Apply' }).click();
    await expect(objectOn(page, /^Frame: /)).toHaveCount(2);
  });

  test('NOT-12 AK2: with notes dealt to frames once more should name the new number for each', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Dealing to frames'));
    await writeNotes(page, 'One', 'Two', 'Three');
    await drawFrame(page, { x: 60, y: 120, title: 'Kitchen' });
    await drawFrame(page, { x: 60, y: 420, title: 'Garden' });
    await selectAll(page);
    await openDealing(page);
    const numbers = panel(page, 'Deal notes').getByText(/^\d notes?$/);
    // Five leaves two or three things in their order, nought changes it.
    await fixChance(page, 5);
    await panel(page, 'Deal notes').getByRole('radio', { name: 'Frames' }).click();
    await expect(numbers).toHaveText(['2 notes', '1 note']);
    await fixChance(page, 0);

    await panel(page, 'Deal notes').getByRole('button', { name: 'Shuffle again' }).click();

    await expect(numbers).toHaveText(['1 note', '2 notes']);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-04: with 390 px and the ${colorScheme} scheme should fit the panels`, async ({
      signIn,
      baseURL,
    }, testInfo) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Narrow notes'));
      await writeNotes(page, 'One', 'Two');
      await page.setViewportSize({ width: 390, height: 780 });
      await page.emulateMedia({ colorScheme });
      await selectAll(page);
      await openFromMenu(page, 'Sort notes');

      expect(await overflow(page)).toBe(0);
      expect(await tooSmall(page, 24)).toEqual([]);
      await expectAccessible(page);
      await page.screenshot({ path: testInfo.outputPath('sort.png') });
    });
  }

  test('ZUG-11: with the right to look only should offer neither labels nor reactions', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = [await signIn('mira'), await signIn('emil')];
    const board = await createBoard(mira, baseURL, 'Only looking');
    await writeNotes(await openBoardPage(mira, board), 'Lanterns');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    const looking = await emil.newPage();
    await looking.goto(`/boards/${board}`);
    await expect(objectOn(looking, /Lanterns/)).toHaveCount(1);

    await looking.keyboard.press('ControlOrMeta+a');

    await expect(bar(looking)).toHaveCount(0);
  });
}

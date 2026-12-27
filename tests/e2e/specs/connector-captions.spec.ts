import { expect, type Locator, type Page } from '@playwright/test';
import {
  inBoardMenu,
  objectOn,
  openWithUsualTools,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';

/** Above the first note, so that nothing is in the way of the line. */
const LEVEL = 150;

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const connector = (page: Page, texts: string): Locator => objectOn(page, `Connector: ${texts}`);

async function placeEllipse(page: Page, x: number, text: string): Promise<void> {
  await page.keyboard.press('o');
  await page.mouse.click(x, LEVEL);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, `Ellipse: ${text}`)).toBeVisible();
}

/** Two ellipses on one level, 180 wide, with a selected connector from 290 to 750 between them. */
async function connectEllipses(page: Page): Promise<void> {
  await writeNotes(page, 'One');
  await placeEllipse(page, 200, 'First');
  await placeEllipse(page, 840, 'Second');
  await page.keyboard.press('l');
  await page.mouse.move(200, LEVEL);
  await page.mouse.down();
  await page.mouse.move(840, LEVEL, { steps: 8 });
  await page.mouse.up();
  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
}

/** Writes on the connector with a double click, and finishes with Escape. */
async function writeAt(page: Page, x: number, text: string): Promise<void> {
  await page.mouse.dblclick(x, LEVEL);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
}

/** The same for whoever sees the board from somewhere else. */
async function openTextAt(page: Page, share: number): Promise<void> {
  const line = objectOn(page, /^Connector/);
  await expect(line).toBeVisible();
  const box = await line.boundingBox();
  if (box === null) throw new Error('The connector is not visible');
  await page.mouse.dblclick(box.x + share * box.width, box.y + box.height / 2);
  await expect(writingField(page)).toBeFocused();
}

interface Texts {
  readonly direction: string;
  readonly fontSize: number;
  /** Share of the way and distance from the line, along the way. */
  readonly places: readonly (readonly [at: number, offset: number])[];
}

interface SavedConnector {
  readonly kind: string;
  readonly props: Record<string, unknown>;
  readonly texts: Record<string, { content: { content: unknown[] } }>;
}

/** The only connector as the server has saved it. */
async function savedConnector(page: Page, board: string): Promise<SavedConnector | undefined> {
  const response = await page.request.get(`/api/boards/${board}/document`);
  const { objects } = (await response.json()) as { objects: SavedConnector[] };
  return objects.find(({ kind }) => kind === 'connector');
}

async function routeOn(page: Page, board: string): Promise<unknown> {
  return (await savedConnector(page, board))?.props.route;
}

/** The lines of the only added text, with everything that changes their look. */
async function writtenOn(page: Page, board: string): Promise<unknown[] | undefined> {
  const texts = Object.entries((await savedConnector(page, board))?.texts ?? {});
  return texts.find(([field]) => field.startsWith('caption/'))?.[1].content.content;
}

/** Where everything stands that is written on the only connector, and how. */
async function textsOn(page: Page, board: string): Promise<Texts> {
  const props = (await savedConnector(page, board))?.props ?? {};
  const places = Object.entries(props)
    .filter(([name, value]) => name.startsWith('captions/') && value !== null)
    .map(([, value]) => value as { at: number; offset: number })
    .map(({ at, offset }) => [Math.round(at * 100) / 100, Math.round(offset)] as const)
    .sort(([a], [b]) => a - b);
  return { direction: String(props.textDirection), fontSize: Number(props.fontSize), places };
}

test.describe('texts on connectors', () => {
  test('OBJ-04 AK18: with double clicks on the line should write a text at each place', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Captions');
    const page = await openWithUsualTools(mira, board);
    await connectEllipses(page);

    await writeAt(page, 382, 'Yes');
    await writeAt(page, 658, 'No');

    await expect(connector(page, 'Yes, No')).toBeVisible();
    await expect
      .poll(async () => (await textsOn(page, board)).places)
      .toEqual([
        [0.2, 0],
        [0.8, 0],
      ]);
    await expectAccessible(page);
  });

  test('OBJ-04 AK18: with the button used twice should find room for both texts', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Gaps');
    const page = await openWithUsualTools(mira, board);
    await connectEllipses(page);
    const add = bar(page).getByRole('button', { name: 'Add text' });
    await add.click();
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('first');
    await page.keyboard.press('Escape');

    await add.click();
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('second');
    await page.keyboard.press('Escape');

    await expect
      .poll(async () => (await textsOn(page, board)).places.map(([at]) => at))
      .toEqual([0.25, 0.5]);
  });

  test('OBJ-04 AK18: with a text left empty should leave nothing on the line', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Empty');
    const page = await openWithUsualTools(mira, board);
    await connectEllipses(page);
    await writeAt(page, 382, 'Yes');
    await expect(connector(page, 'Yes')).toBeVisible();

    await page.mouse.dblclick(382, LEVEL);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Escape');

    await expect.poll(async () => (await textsOn(page, board)).places).toEqual([]);
  });

  test('OBJ-04 AK18: with Enter should add the first text in the middle, and open a chosen one later', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Enter');
    const page = await openWithUsualTools(mira, board);
    await connectEllipses(page);
    await objectOn(page, /^Connector/).focus();

    await page.keyboard.press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Maybe');
    await page.keyboard.press('Escape');

    await expect(connector(page, 'Maybe')).toBeVisible();
    await expect.poll(async () => (await textsOn(page, board)).places).toEqual([[0.5, 0]]);
    await writeAt(page, 658, 'No');
    await page.mouse.click(520, LEVEL);
    await page.mouse.click(658, LEVEL);
    await page.keyboard.press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('!');
    await page.keyboard.press('Escape');
    await expect(connector(page, 'Maybe, No!')).toBeVisible();
  });

  test('OBJ-04 AK19: with Ctrl or ⌘ held close to the line should stay beside it, also on another path', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Beside');
    const page = await openWithUsualTools(mira, board);
    await connectEllipses(page);
    await writeAt(page, 382, 'Yes');
    await page.mouse.move(382, LEVEL);
    await page.mouse.down();
    await page.keyboard.down('ControlOrMeta');

    await page.mouse.move(428, LEVEL + 5, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('ControlOrMeta');

    const placesOn = async () => (await textsOn(page, board)).places;
    await expect.poll(placesOn).toEqual([[0.3, 6]]);
    await bar(page).getByRole('button', { name: 'Line', exact: true }).click();
    const path = page.getByRole('dialog').getByRole('button', { name: 'Curved' });
    await path.click();
    await expect(path).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => routeOn(page, board)).toBe('curved');
    expect(await placesOn()).toEqual([[0.3, 6]]);
  });

  test('OBJ-04 AK19: with a text dragged along the line and off it should keep its new place', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Drag');
    const page = await openWithUsualTools(mira, board);
    await connectEllipses(page);
    await writeAt(page, 382, 'Yes');
    const placeOf = async () => (await textsOn(page, board)).places[0];
    await expect.poll(placeOf).toEqual([0.2, 0]);

    await page.mouse.move(382, LEVEL);
    await page.mouse.down();
    await page.mouse.move(520, LEVEL + 3, { steps: 5 });
    await page.mouse.up();
    await expect.poll(placeOf).toEqual([0.5, 0]);
    await page.mouse.move(520, LEVEL);
    await page.mouse.down();
    await page.mouse.move(520, LEVEL - 50, { steps: 5 });
    await page.mouse.up();

    await expect.poll(async () => (await placeOf())?.[0]).toBe(0.5);
    await expect.poll(async () => (await placeOf())?.[1]).toBeLessThan(-20);
  });

  test('OBJ-04 AK20: with the keyboard alone should choose, move and remove a text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Keys');
    const page = await openWithUsualTools(mira, board);
    await connectEllipses(page);
    await writeAt(page, 382, 'Yes');
    await writeAt(page, 658, 'No');
    await objectOn(page, /^Connector/).focus();
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Connector', exact: true }).press('Enter');
    await page.getByRole('menuitem', { name: 'Move text with arrow keys' }).press('Enter');

    await page.keyboard.press('ArrowDown');

    // The menu goes on from the text written last to the first one.
    await expect
      .poll(async () => (await textsOn(page, board)).places)
      .toEqual([
        [0.2, 6],
        [0.8, 0],
      ]);
    await page.keyboard.press('Delete');
    await expect(connector(page, 'No')).toBeVisible();
  });

  test('OBJ-04 AK21: with the direction and size chosen should change all texts of the line', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Look');
    const page = await openWithUsualTools(mira, board);
    await connectEllipses(page);
    await expect(bar(page).getByRole('button', { name: 'Text on the line' })).toHaveCount(0);
    await writeAt(page, 382, 'Yes');

    await bar(page).getByRole('button', { name: 'Text on the line' }).click();
    const choice = (name: string) =>
      page.getByRole('dialog').getByRole('button', { name, exact: true });
    await expect(choice('Level')).toHaveAttribute('aria-pressed', 'true');
    await choice('Along the line').click();
    await choice('24').click();

    await expect(choice('Along the line')).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(() => textsOn(page, board))
      .toMatchObject({ direction: 'along', fontSize: 24 });
  });

  test('OBJ-04 AK21: with a text on a narrow page should fit all of the bar', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Narrow'));
    await connectEllipses(page);
    await writeAt(page, 382, 'Yes');

    await page.setViewportSize({ width: 390, height: 844 });

    await expect(bar(page).getByRole('button', { name: 'Text on the line' })).toBeVisible();
    await expect(bar(page).getByRole('button', { name: 'Swap line ends' })).toHaveCount(0);
    const fits = bar(page).evaluate(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth);
    expect(await fits).toBe(true);
  });

  test('OBJ-04 AK21: with bold, a colour and a list should write them like in any other text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Formats');
    const page = await openWithUsualTools(mira, board);
    await connectEllipses(page);
    const tools = page.getByRole('toolbar', { name: 'Text formatting' });
    await page.mouse.dblclick(428, LEVEL);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Yes');
    await page.keyboard.press('ControlOrMeta+a');

    await tools.getByRole('button', { name: 'Bold' }).click();
    await tools.getByRole('button', { name: 'Text colour' }).click();
    await tools.getByRole('button', { name: 'Blue', exact: true }).click();
    await tools.getByRole('button', { name: 'List', exact: true }).click();
    await tools.getByRole('button', { name: 'Bulleted list' }).click();

    await expect
      .poll(() => writtenOn(page, board))
      .toEqual([
        {
          type: 'paragraph',
          attrs: { list: 'bullet', level: 0 },
          content: [
            {
              type: 'text',
              text: 'Yes',
              marks: [{ type: 'bold' }, { type: 'color', attrs: { color: 'blue' } }],
            },
          ],
        },
      ]);
    // Where the line leaves room for it, with the bullet ahead of the word.
    const word = await writingField(page).getByText('Yes').boundingBox();
    expect(Math.abs((word?.x ?? 0) + (word?.width ?? 0) / 2 - 428)).toBeLessThan(20);
  });

  test('OBJ-04 AK22, SVE-01 AK1: with several texts should find each of them', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Find'));
    await connectEllipses(page);
    await writeAt(page, 382, 'Wood dry');
    await writeAt(page, 658, 'Wood wet');
    await page.getByRole('banner').getByRole('button', { name: 'Search this board' }).click();
    const search = page.getByRole('search', { name: 'Search this board' });

    await search.getByRole('searchbox').fill('wood');

    await expect(search.getByRole('status')).toContainText('Result 1 of 2');
    await search.getByRole('searchbox').fill('wet');
    await expect(search.getByRole('status')).toContainText('Result 1 of 1');
    await expect(search.getByRole('status')).toContainText('Wood wet');
  });

  test('OBJ-04 AK22, SVE-03 AK2: with an earlier version should show and bring back every text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Earlier'));
    await connectEllipses(page);
    await writeAt(page, 382, 'Yes');
    await writeAt(page, 658, 'No');
    await expect(connector(page, 'Yes, No')).toBeVisible();
    await (await inBoardMenu(page, 'Versions', { within: 'Versions and history' })).click();
    const list = page.getByRole('complementary', { name: 'Versions' });
    await list.getByRole('textbox', { name: 'Name for the board as it is now' }).fill('Both');
    await list.getByRole('button', { name: 'Save version' }).click();
    await expect(page.getByText('Version “Both” saved.')).toBeVisible();
    await page.mouse.click(520, LEVEL);
    await page.mouse.click(382, LEVEL);
    await page.keyboard.press('Delete');
    await expect(connector(page, 'No')).toBeVisible();

    await list.getByRole('button', { name: /^Both/ }).click();

    const view = page.getByRole('dialog', { name: /^Version from/ });
    await expect(view.getByRole('group', { name: 'Connector: Yes, No' })).toBeVisible();
    await view.getByRole('button', { name: 'Restore this version' }).click();
    await expect(view).toHaveCount(0);
    await expect(connector(page, 'Yes, No')).toBeVisible();
  });

  test('OBJ-04 AK22, WRK-04: with Incognito turned on should still show every text to everybody', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Not hidden', jonas);
    const page = await openWithUsualTools(mira, board);
    await connectEllipses(page);
    await writeAt(page, 382, 'Yes');
    const other = await openWithUsualTools(jonas, board);
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Start Incognito' }).click();

    const start = page.getByRole('dialog', { name: 'Incognito', exact: true });
    await start.getByRole('button', { name: 'Start', exact: true }).click();

    for (const each of [page, other]) {
      const begun = each.locator('[aria-live]').filter({ hasText: 'Incognito has begun.' });
      await expect(begun).toHaveCount(1, { timeout: 20_000 });
      await expect(connector(each, 'Yes')).toBeVisible();
    }
    // One written meanwhile as well.
    await openTextAt(page, 0.8);
    await page.keyboard.type('No');
    await page.keyboard.press('Escape');
    for (const each of [page, other]) await expect(connector(each, 'Yes, No')).toBeVisible();
  });

  test('OBJ-04 AK22: with two people writing on the same connector should keep both texts', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Together', jonas);
    const first = await openWithUsualTools(mira, board);
    await connectEllipses(first);
    const second = await openWithUsualTools(jonas, board);

    await Promise.all([openTextAt(first, 0.2), openTextAt(second, 0.8)]);
    await first.keyboard.type('Yes');
    await second.keyboard.type('No');
    await first.keyboard.press('Escape');
    await second.keyboard.press('Escape');

    for (const page of [first, second]) {
      await expect(connector(page, 'Yes, No')).toBeVisible();
    }
  });
});

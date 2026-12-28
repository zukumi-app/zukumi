import { expect, type Locator, type Page } from '@playwright/test';
import { expectAt, objectOn, openBoardPage, settledCenterOf, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, giveRight, idOf, openPage, test, type DemoKey } from '../real-server.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const table = (page: Page): Locator => objectOn(page, /^Table/);
const kanban = (page: Page): Locator => objectOn(page, /^Kanban board/);

type SignIn = (
  person: DemoKey,
) => ReturnType<Page['context']> | Promise<ReturnType<Page['context']>>;

/** A board with a note and something from the menu, whose texts have been written. */
async function open(
  signIn: SignIn,
  baseURL: string | undefined,
  kind: 'Kanban board' | 'Table',
  ...texts: string[]
): Promise<{ page: Page; other: () => Promise<Page> }> {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Lines');
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: kind, exact: true }).click();
  await expect(page.getByRole('textbox', { name: new RegExp(`^${kind}`) })).toBeFocused();
  for (const text of texts) {
    await page.keyboard.type(text);
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Escape');
  await expect(bar(page)).toBeVisible();
  return { page, other: () => openBoardPage(mira, board) };
}

async function boxOf(
  object: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  await settledCenterOf(object);
  const box = await object.boundingBox();
  if (box === null) throw new Error('The object is not visible');
  return box;
}

const widthOf = async (object: Locator): Promise<number> =>
  Math.round((await object.boundingBox())?.width ?? 0);

/** What is drawn at a point of the page. */
const colourAt = async (page: Page, x: number, y: number): Promise<string> =>
  (await page.screenshot({ clip: { x, y, width: 4, height: 4 } })).toString('base64');

/** Takes the pointer somewhere without letting go. */
async function hold(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
}

/** Names of the columns in the list, from left to right. */
async function columnsOf(page: Page): Promise<string[]> {
  await bar(page).getByRole('button', { name: 'Columns' }).click();
  const names = await page
    .getByRole('listitem')
    .getByRole('group')
    .evaluateAll((all) => all.map((each) => each.getAttribute('aria-label') ?? ''));
  await page.keyboard.press('Escape');
  return names;
}

test('OBJ-08 AK5: with the line between two columns dragged should show the width at once and take it back in one step', async ({
  signIn,
  baseURL,
}) => {
  const { page } = await open(signIn, baseURL, 'Table', 'Name');
  const { x, y, width, height } = await boxOf(table(page));
  // The elements wait until the drag is over, so only the drawing tells what is seen meanwhile.
  const lowestRow = y + (height * 5) / 6;
  const paper = await colourAt(page, x + width / 2, lowestRow);
  const beyond = (): Promise<string> => colourAt(page, x + width + 30, lowestRow);
  expect(await beyond()).not.toBe(paper);

  await hold(page, [x + width / 3, y + height / 2], [x + width / 3 + 60, y + height / 2]);
  await expect.poll(beyond).toBe(paper);
  await page.mouse.up();
  await expect.poll(() => widthOf(table(page))).toBe(Math.round(width) + 60);
  await expect(bar(page)).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();

  await expect.poll(() => widthOf(table(page))).toBe(Math.round(width));
});

test('OBJ-08 AK5: with Escape while dragging should leave the table as it was', async ({
  signIn,
  baseURL,
}) => {
  const { page } = await open(signIn, baseURL, 'Table', 'Name');
  const { x, y, width, height } = await boxOf(table(page));
  await hold(page, [x + width / 3, y + height / 2], [x + width / 3 + 60, y + height / 2]);

  await page.keyboard.press('Escape');
  await page.mouse.up();

  await expect.poll(() => widthOf(table(page))).toBe(Math.round(width));
});

test('OBJ-08 AK5: with a double click on the line behind a column should make it as wide as its text', async ({
  signIn,
  baseURL,
}) => {
  const { page } = await open(signIn, baseURL, 'Table', 'Name');
  const { x, y, width, height } = await boxOf(table(page));

  await page.mouse.dblclick(x + width / 3, y + height / 2);

  await expect.poll(() => widthOf(table(page))).toBeLessThan(width - 60);
  await expect(page.getByRole('textbox', { name: /^Table/ })).toHaveCount(0);
});

test('OBJ-08 AK5: with the grip above a column dragged should bring it to another place', async ({
  signIn,
  baseURL,
}) => {
  const { page } = await open(signIn, baseURL, 'Table', 'Name', 'Day', 'Place');
  const { x, y, width } = await boxOf(table(page));

  await hold(page, [x + width / 6, y], [x + width - 10, y]);
  await page.mouse.up();

  await expect(bar(page)).toBeVisible();
  expect(await columnsOf(page)).toEqual(['1. Day', '2. Place', '3. Name']);
});

test('OBJ-08 AK5: with two people dragging columns at the same time should keep every column once', async ({
  signIn,
  baseURL,
}) => {
  const { page, other } = await open(signIn, baseURL, 'Table', 'Name', 'Day', 'Place');
  const second = await other();
  await table(second).click({ force: true, position: { x: 20, y: 100 } });
  await expect(bar(second)).toBeVisible();
  const [mine, theirs] = [await boxOf(table(page)), await boxOf(table(second))];

  await hold(page, [mine.x + mine.width / 6, mine.y], [mine.x + mine.width - 10, mine.y]);
  await hold(second, [theirs.x + (theirs.width * 5) / 6, theirs.y], [theirs.x + 10, theirs.y]);
  await Promise.all([page.mouse.up(), second.mouse.up()]);

  const expected = ['Day', 'Name', 'Place'];
  for (const each of [page, second]) {
    await expect(bar(each)).toBeVisible();
    await expect
      .poll(async () => (await columnsOf(each)).map((name) => name.slice(3)).toSorted())
      .toEqual(expected);
  }
  expect(await columnsOf(page)).toEqual(await columnsOf(second));
});

test('OBJ-10 AK5: with a column of a kanban board should size it by dragging and by number, and move it by its grip', async ({
  signIn,
  baseURL,
}) => {
  const { page } = await open(signIn, baseURL, 'Kanban board', 'Garden');
  const { x, y, width, height } = await boxOf(kanban(page));
  // Three columns of 264 with gaps of 12, below a title.
  const scale = width / 840;
  const line = x + 282 * scale;

  await hold(page, [line, y + height / 2], [line - 40 * scale, y + height / 2]);
  await page.mouse.up();
  await expect.poll(() => widthOf(kanban(page))).toBeCloseTo(width - 40 * scale, -1);
  await bar(page).getByRole('button', { name: 'Columns' }).click();
  await expectAccessible(page, true);
  const first = page.getByRole('group', { name: 'To do' }).getByRole('spinbutton');
  await expect(first).toHaveValue('224');
  await first.fill('264');
  await first.press('Enter');
  await expect.poll(() => widthOf(kanban(page))).toBeCloseTo(width, -1);
  await page.keyboard.press('Escape');
  await hold(page, [x + 144 * scale, y + 50 * scale], [x + 500 * scale, y + 50 * scale]);
  await page.mouse.up();

  await expect(bar(page)).toBeVisible();
  expect(await columnsOf(page)).toEqual(['In progress', 'To do', 'Done']);
});

/** As the clipboard hands over a table of an office program. */
async function pasteTable(page: Page, rows: readonly (readonly string[])[]): Promise<void> {
  await page.evaluate(
    (content) => {
      const data = new DataTransfer();
      data.setData('text/plain', content);
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      document.querySelector('[data-area=canvas] [role=application]')?.dispatchEvent(event);
    },
    rows.map((row) => row.join('\t')).join('\n'),
  );
  const panel = page.getByRole('dialog', { name: 'Insert a list' });
  await expect(panel.getByRole('radio', { name: 'Table' })).toBeChecked();
  await panel.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(table(page)).toBeVisible();
}

/** A board with one note and nothing being written. */
async function openPlain(signIn: SignIn, baseURL: string | undefined): Promise<Page> {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Pasted'));
  await writeNotes(page, 'One');
  await page.keyboard.press('Escape');
  return page;
}

test('OBJ-08 AK3: with a table from another program pasted should have each text in its cell', async ({
  signIn,
  baseURL,
}) => {
  const page = await openPlain(signIn, baseURL);

  await pasteTable(page, [
    ['Name', 'Task'],
    ['Mira', 'Paint'],
    ['Jonas', 'Carry'],
  ]);

  await expect(bar(page)).toBeVisible();
  // Both lists name the first cell of each line, which only fits if no text has moved.
  expect(await columnsOf(page)).toEqual(['1. Name', '2. Task']);
  await bar(page).getByRole('button', { name: 'Rows' }).click();
  await expect(page.getByRole('group', { name: '3. Jonas' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('banner').getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.locator('[data-entry]').filter({ hasText: 'Table' })).toContainText(
    /Name · Task\s*Mira · Paint\s*Jonas · Carry/,
  );
});

const addRow = (page: Page): Locator => page.getByRole('button', { name: 'Add row', exact: true });

test('OBJ-08 AK4: with the most columns a table may have should keep the plus and say why it does nothing', async ({
  signIn,
  baseURL,
}) => {
  const page = await openPlain(signIn, baseURL);
  // With enough rows to leave room for the plus when all of it is in view.
  const row = Array.from({ length: 30 }, (_, index) => String(index + 1));
  await pasteTable(
    page,
    Array.from({ length: 12 }, () => row),
  );
  await expect(bar(page)).toBeVisible();
  await expect(addRow(page)).toBeVisible();
  const plus = page.getByRole('button', { name: 'Add column', exact: true });
  const before = await settledCenterOf(plus);
  await page.getByRole('button', { name: 'Show everything' }).click();
  // The view only changes with the next frame. Until then, the plus is still where it was.
  await expect
    .poll(async () => (await plus.boundingBox())?.x ?? before.x)
    .toBeGreaterThan(before.x);
  await expect(plus).toHaveAttribute('aria-disabled', 'true');
  await expect(plus).toHaveAccessibleDescription('A table can have up to 30 columns.');

  // It stays a target although it is locked, which a usual click would wait for.
  const { x, y } = await settledCenterOf(plus);
  await page.mouse.click(x, y);

  await expect(
    page.getByRole('status').getByText('A table can have up to 30 columns.'),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^Table/ })).toHaveCount(0);
});

test('OBJ-08 AK4: with the table being written in, dragged or chosen with others should offer no plus', async ({
  signIn,
  baseURL,
}) => {
  const { page } = await open(signIn, baseURL, 'Table', 'Name');
  await expect(addRow(page)).toBeVisible();
  const { x, y, width, height } = await boxOf(table(page));

  await page.mouse.dblclick(x + width / 2, y + height / 2);
  await expect(page.getByRole('textbox', { name: /^Table/ })).toBeFocused();
  await expect(addRow(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(addRow(page)).toBeVisible();
  await hold(page, [x + width / 2, y + height / 2], [x + width / 2 + 40, y + height / 2]);
  await expect(addRow(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(addRow(page)).toBeVisible();
  await objectOn(page, /^Note, Straw: One/).click({ force: true, modifiers: ['Shift'] });

  await expect(page.locator('[role="group"][aria-current="true"]')).toHaveCount(2);
  await expect(addRow(page)).toHaveCount(0);
});

test('OBJ-08 AK4: with a person who may only read should offer no plus', async ({
  signIn,
  baseURL,
}) => {
  const [mira, emil] = [await signIn('mira'), await signIn('emil')];
  const board = await createBoard(mira, baseURL, 'Read only');
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^Table/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(addRow(page)).toBeVisible();
  await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
  // Without the right to edit there are no tools to wait for.
  const reader = await openPage(emil, `/boards/${board}`);

  await table(reader).click({ force: true, position: { x: 60, y: 60 } });

  await expect(reader.locator('[role="group"][aria-current="true"]')).toHaveCount(1);
  await expect(addRow(reader)).toHaveCount(0);
});

test('ZFL-12 AK1: with a button of the bar just clicked should still copy and paste the table', async ({
  signIn,
  baseURL,
}) => {
  const { page } = await open(signIn, baseURL, 'Table', 'Name');
  await bar(page).getByRole('button', { name: 'First row is a header' }).click();

  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('ControlOrMeta+v');

  await expect(table(page)).toHaveCount(2);
});

test('ZFL-16 AK4: with a table copied should give other programs its rows and columns', async ({
  signIn,
  baseURL,
}) => {
  const { page } = await open(signIn, baseURL, 'Table', 'Name', 'Cost', 'Due', 'Paint', '12');
  // Listens before the key is pressed. The text itself arrives later.
  const copied = await page.evaluateHandle(() => ({
    text: new Promise<string | undefined>((resolve) => {
      document.addEventListener(
        'copy',
        ({ clipboardData }) => {
          resolve(clipboardData?.getData('text/plain'));
        },
        { once: true },
      );
    }),
  }));

  await page.keyboard.press('ControlOrMeta+c');

  expect(await copied.evaluate(({ text }) => text)).toBe('Name\tCost\tDue\nPaint\t12\t\n\t\t');
});

test('OBJ-10 AK1: with a card dragged should show where in the other column it comes to lie', async ({
  signIn,
  baseURL,
}) => {
  const { page } = await open(signIn, baseURL, 'Kanban board', 'Party');
  await page
    .getByRole('button', { name: /^Add card/ })
    .first()
    .click();
  await page.keyboard.type('Drinks');
  await page.keyboard.press('Escape');
  const board = await boxOf(kanban(page));
  const card = await settledCenterOf(objectOn(page, /Drinks/));
  // Between the title of the second column and its first card, beside the guide in the middle.
  const usualWidth = 840;
  const scale = board.width / usualWidth;
  const clip = { x: board.x + 310 * scale, y: board.y + 85 * scale, width: 20, height: 8 };
  const seen = async (): Promise<string> => (await page.screenshot({ clip })).toString('base64');
  const before = await seen();

  await hold(page, [card.x, card.y], [board.x + 420 * scale, board.y + 300 * scale]);

  await expect.poll(seen).not.toBe(before);
  await page.mouse.up();
  // The first card in either column, so only the column changes.
  await expectAt(objectOn(page, /Drinks/), board.x + 420 * scale, card.y);
});

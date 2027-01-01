import { expect, type Locator, type Page } from '@playwright/test';
import {
  expectAt,
  objectOn,
  openBoardPage,
  outOfReach,
  settledCenterOf,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

const listPanel = (page: Page): Locator => page.getByRole('dialog', { name: 'Notes from a list' });
const templates = (page: Page): Locator => page.getByRole('dialog', { name: 'Templates' });
const templateCard = (page: Page, name: string): Locator =>
  templates(page).getByRole('listitem').getByRole('button', { name });
const lines = (page: Page): Locator => page.getByRole('textbox', { name: 'One line per note' });

/** Kept free between a new object and the window or a bar. */
const room = 48;

async function boxOf(
  part: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await part.boundingBox();
  if (box === null) throw new Error('It is not visible');
  return box;
}

/** In the middle of what the toolbar leaves of the canvas. */
async function expectInTheMiddle(page: Page, object: Locator): Promise<void> {
  const canvas = await boxOf(page.getByRole('application'));
  const tools = await boxOf(page.getByRole('toolbar', { name: 'Tools' }));
  await expectAt(object, canvas.x + canvas.width / 2, (canvas.y + tools.y) / 2);
}

/** Pastes as another program would have copied it. */
async function pasteText(page: Page, text: string): Promise<void> {
  await page.evaluate((content) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', content);
    // Firefox leaves out the data when the event is created with them.
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    (document.activeElement ?? document.body).dispatchEvent(event);
  }, text);
}

test('NOT-06 AK1, AK3: with lines typed should preview the notes and create them on request', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'List'));
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Notes from a list' }).click();
  await expect(lines(page)).toBeFocused();

  await page.keyboard.type('- Bread\n\n- Milk');
  await expect(listPanel(page).getByText('2 notes')).toBeVisible();
  await expect(objectOn(page, /Bread/)).toHaveCount(0);
  await expectAccessible(page);
  await page.keyboard.press(`${mod}+Enter`);

  await expect(objectOn(page, 'Note, Straw: Bread')).toBeVisible();
  await expect(objectOn(page, 'Note, Straw: Milk')).toBeVisible();
  await expect(listPanel(page)).toHaveCount(0);
});

test('NOT-06 AK2: with a list inserted should take all of it back in one step', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Undo list'));
  await writeNotes(page, 'One');
  await pasteText(page, 'Bread\nMilk\nSalt');
  await listPanel(page).getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(objectOn(page, /Salt/)).toBeVisible();

  await page.keyboard.press(`${mod}+z`);

  await expect(objectOn(page, /Note/)).toHaveCount(1);
});

test('NOT-06 AK1: with a table pasted should count its cells, and Escape should leave no trace', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Table'));
  await writeNotes(page, 'One');

  await pasteText(page, 'Mira\tDraw\nPia\tWrite');
  await listPanel(page).getByRole('radio', { name: 'Notes' }).click();
  await expect(listPanel(page).getByText('4 notes')).toBeVisible();
  await lines(page).press('Escape');

  await expect(listPanel(page)).toHaveCount(0);
  await expect(objectOn(page, /Note/)).toHaveCount(1);
});

test('ZFL-16 AK2: with a single line pasted should become a note at once', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Line'));
  await writeNotes(page, 'One');
  await page.keyboard.press('Escape');

  await pasteText(page, 'Bread');

  await expect(objectOn(page, 'Note, Straw: Bread')).toBeVisible();
});

test('BRD-03 AK1, AK2: with an empty board should offer a list until the first object is there', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Empty'));
  const offer = page.getByRole('button', { name: 'Notes from a list' });
  await expect(offer).toBeVisible();

  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('One');

  await expect(offer).toHaveCount(0);
});

test('ZFL-11 AK1: with another usual word should find the block and show only its name', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Words'));
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Insert more' }).click();
  const found = page.getByRole('group', { name: 'Insert more' }).getByRole('listitem');

  await page.getByRole('searchbox', { name: 'Search' }).fill('flowchart');
  await expect(found).toHaveText(['Swimlanes']);
  await page.getByRole('searchbox', { name: 'Search' }).fill('post-it');

  // Enter takes the first one.
  await expect(found.getByRole('button')).toHaveCount(2);
  await expect(found.first().getByRole('button', { name: 'Note in the toolbar' })).toBeVisible();
  await expect(found.last()).toHaveText('Note pad');
});

test('ZFL-11 AK1: with the list open should show tools only and lead to all templates with one entry', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Prepared'));
  await writeNotes(page, 'One');
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/template-offers')) asked.push(request.url());
  });
  await page.getByRole('button', { name: 'Insert more' }).click();
  const list = page.getByRole('group', { name: 'Insert more' });
  await expect(list.getByRole('button', { name: 'Table', exact: true })).toBeVisible();
  await expect(list.getByRole('button', { name: 'SWOT analysis' })).toHaveCount(0);
  await list.getByRole('searchbox', { name: 'Search' }).fill('swot');
  await expect(list.getByRole('status')).toHaveText('Nothing found for “swot”.');
  await list.getByRole('searchbox', { name: 'Search' }).fill('template');
  await expect(list.getByRole('listitem')).toHaveText(['Template']);
  await expectAccessible(page);
  expect(asked).toEqual([]);

  await page.keyboard.press('Enter');

  await expect(list).toHaveCount(0);
  await expect(templateCard(page, 'SWOT analysis')).toBeVisible();
});

test('BAR-05 AK1: with nothing found to insert should say so in a place that screen readers already know', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Nothing'));
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Insert more' }).click();
  const list = page.getByRole('group', { name: 'Insert more' });
  await list.getByRole('status').evaluate((place) => {
    place.dataset['known'] = '';
  });

  await list.getByRole('searchbox', { name: 'Search' }).fill('zeppelin');

  await expect(list.locator('[data-known]')).toHaveText('Nothing found for “zeppelin”.');
});

test('ZFL-11 AK1, BRD-06 AK1: with a template on its way from a slow server should say so and take no other meanwhile', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Slow'));
  await writeNotes(page, 'One');
  const { promise: isAllowed, resolve: allow } = Promise.withResolvers<undefined>();
  await page.route('**/api/boards/*/templates/*', async (route) => {
    await isAllowed;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Template', exact: true }).click();
  await templateCard(page, 'SWOT analysis').click();
  const use = templates(page).getByRole('button', { name: 'Use template' });

  await use.click();

  await expect(templates(page).getByText('Preparing “SWOT analysis” …')).toBeVisible();
  await expect(use).toBeDisabled();
  await expectAccessible(page);
  allow(undefined);
  await expect(templates(page)).toHaveCount(0);
  await expect(page.getByText('“SWOT analysis” is now on the board.')).toBeVisible();
});

test('ZFL-11 AK1, PER-11 AK1: with a block searched for among the commands should insert it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Commands'));
  await writeNotes(page, 'One');
  await page.keyboard.press(`${mod}+k`);

  await page.getByRole('combobox', { name: 'Search for a command' }).fill('spreadsheet');
  await page.keyboard.press('Enter');

  await expect(objectOn(page, /^Table:/)).toBeVisible();
});

test('ZFL-11 AK1: with a part of a name and Enter should take the first match', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Search'));
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Insert more' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search' })).toBeFocused();
  await expectAccessible(page);

  await page.keyboard.type('lis');
  await page.keyboard.press('Enter');

  await expect(listPanel(page)).toBeVisible();
});

test('NOT-06: with 390 pixels should show the whole panel within reach', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Narrow'));
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByRole('button', { name: 'Notes from a list' }).click();

  expect(await outOfReach(listPanel(page))).toEqual([]);
  expect(await overflow(page)).toBe(0);
});

test('NOT-06 AK3: with typing right after the click should lose no letter to the board', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'At once'));
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Insert more' }).click();

  await page.keyboard.type('list');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Bread');

  await expect(lines(page)).toHaveValue('Bread');
  await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
});

for (const [name, object] of [
  ['Table', /^Table:/],
  ['Kanban board', /^Kanban board:/],
  ['Mind map', /^Mind map topic:/],
  ['Card', /^Card, White:/],
] as const) {
  test(`ZFL-11 AK3: with an empty board should put it in the middle: ${name}`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Middle'));
    await page.setViewportSize({ width: 1440, height: 900 });
    const invitation = objectOn(page, 'Note, Straw: empty');
    await expect(invitation).toBeVisible();

    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.getByRole('button', { name, exact: true }).click();

    await expect(invitation).toHaveCount(0);
    await expectInTheMiddle(page, objectOn(page, object));
  });
}

test('ZFL-11 AK3: with a note in the middle should stand beside it, clear of window and bars', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Beside'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await writeNotes(page, 'One');

  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Kanban board', exact: true }).click();
  await settledCenterOf(objectOn(page, /^Kanban board:/));

  const [kanban, note, canvas, tools] = await Promise.all([
    boxOf(objectOn(page, /^Kanban board:/)),
    boxOf(objectOn(page, 'Note, Straw: One')),
    boxOf(page.getByRole('application')),
    boxOf(page.getByRole('toolbar', { name: 'Tools' })),
  ]);
  const isApart =
    kanban.x + kanban.width <= note.x ||
    note.x + note.width <= kanban.x ||
    kanban.y + kanban.height <= note.y ||
    note.y + note.height <= kanban.y;
  expect(isApart).toBe(true);
  expect(kanban.x - canvas.x).toBeGreaterThanOrEqual(room);
  expect(kanban.y - canvas.y).toBeGreaterThanOrEqual(room);
  expect(canvas.x + canvas.width - kanban.x - kanban.width).toBeGreaterThanOrEqual(room);
  expect(tools.y - kanban.y - kanban.height).toBeGreaterThanOrEqual(room);
});

test('PER-03 AK4: with the toolbar to adjust, in German, should lead to its settings until the search changes', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira', 'de-DE');
  const page = await mira.newPage();
  await page.goto(`/boards/${await createBoard(mira, baseURL, 'Leiste')}`);

  await page.getByRole('button', { name: 'Mehr einfügen' }).click();
  await page.getByRole('button', { name: 'Werkzeugleiste anpassen' }).click();

  const dialog = page.getByRole('dialog', { name: 'Meine Einstellungen' });
  const search = dialog.getByRole('searchbox', { name: 'Einstellungen suchen' });
  await expect(search).toHaveValue('Werkzeugleiste');
  await expect(dialog.getByText('7 Einstellungen gefunden')).toBeVisible();
  await expect(dialog.getByText('Namen der Werkzeuge', { exact: true })).toBeVisible();

  await search.fill('');

  await expect(dialog.getByRole('heading', { name: 'Allgemein' })).toBeVisible();
});

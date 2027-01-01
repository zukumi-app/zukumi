import { expect, type Locator, type Page } from '@playwright/test';
import { objectsIn } from '../answers.ts';
import { objectOn, openWithUsualTools, writingField } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { dialogOf, download, openExport } from '../support/export.ts';

const tools = (page: Page): Locator => page.getByRole('toolbar', { name: 'Text formatting' });
const button = (page: Page, name: RegExp | string): Locator =>
  tools(page).getByRole('button', { name });

async function insert(page: Page, name: string): Promise<void> {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

async function placeWith(page: Page, key: string): Promise<void> {
  await page.keyboard.press('Escape');
  await page.keyboard.press(key);
  await page.mouse.click(400, 350);
}

async function writeOnLine(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await page.mouse.move(250, 250);
  await page.mouse.down();
  await page.mouse.move(800, 250, { steps: 8 });
  await page.mouse.up();
  await expect(objectOn(page, /^Connector/)).toHaveCount(1);
  await page.mouse.dblclick(525, 250);
}

/** Every run of characters on the board with the names of its looks. */
async function writtenOn(page: Page, board: string): Promise<unknown[]> {
  const objects = await objectsIn(await page.request.get(`/api/boards/${board}/document`));
  return objects
    .flatMap(({ texts }) => Object.values(texts ?? {}))
    .flatMap(({ content }) => content.content)
    .flatMap(({ content = [] }) => content)
    .map(({ text, marks = [] }) => [text, marks.map(({ type }) => type)]);
}

/** What every object on the board keeps itself. */
async function keptOn(page: Page, board: string): Promise<unknown[]> {
  const objects = await objectsIn(await page.request.get(`/api/boards/${board}/document`));
  return objects.map(({ props }) => props);
}

/** Cells, cards and topics have fields of their own. */
const fieldInUse = (page: Page): Locator => page.locator('[contenteditable="true"]:focus');

/** Some keep the colour of all their words themselves, so that it counts for every word to come. */
const kinds = [
  ['a note', () => Promise.resolve(), ['bold', 'color'], {}],
  ['a text', (page: Page) => placeWith(page, 't'), ['bold'], { color: 'blue' }],
  ['a shape', (page: Page) => placeWith(page, 'o'), ['bold'], { textColor: 'blue' }],
  ['a connector', writeOnLine, ['bold', 'color'], {}],
  ['a card', (page: Page) => insert(page, 'Card'), ['bold', 'color', 'size'], {}],
  ['a table cell', (page: Page) => insert(page, 'Table'), ['bold', 'color'], {}],
  ['a mind map', (page: Page) => insert(page, 'Mind map'), ['bold', 'color', 'size'], {}],
] as const;

for (const [name, begin, looks, kept] of kinds) {
  test(`OBJ-01 AK3: with nothing marked in ${name} should change all of its words and what follows`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Whole text');
    const page = await openWithUsualTools(mira, board);
    await expect(writingField(page)).toBeFocused();
    await begin(page);
    await expect(fieldInUse(page)).toHaveCount(1);
    await page.keyboard.type('one two');
    for (let count = 0; count < 3; count += 1) await page.keyboard.press('Shift+ArrowLeft');
    await button(page, 'Bold').click();
    await button(page, /^Text size/).click();
    await page.getByRole('button', { name: '14', exact: true }).click();
    await expect(fieldInUse(page)).toHaveCount(1);
    await page.keyboard.press('ArrowRight');
    await expect(button(page, 'Bold')).toHaveAttribute('aria-pressed', 'false');
    await expect(button(page, 'Text size: –')).toBeVisible();

    await button(page, 'Bold').click();
    await button(page, 'Text colour').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Blue', exact: true }).click();
    await button(page, /^Text size/).click();
    await page.getByRole('button', { name: '20', exact: true }).click();
    await expect(button(page, 'Text size: 20')).toBeVisible();
    await expect(fieldInUse(page)).toHaveCount(1);
    await page.keyboard.type('!');

    await expect.poll(() => writtenOn(page, board)).toEqual([['one two!', looks]]);
    expect(await keptOn(page, board)).toContainEqual(expect.objectContaining(kept));
  });
}

test('OBJ-01 AK3: with a colour for all words should show what follows in it to others and in a file', async ({
  signIn,
  baseURL,
}) => {
  const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
  const board = await createBoard(mira, baseURL, 'Colour for others', jonas);
  const page = await openWithUsualTools(mira, board);
  await expect(writingField(page)).toBeFocused();
  const other = await openWithUsualTools(jonas, board);
  await placeWith(page, 't');
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('one');
  await button(page, 'Text colour').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Blue', exact: true }).click();
  await page.keyboard.type(' two');
  await expect(objectOn(other, /one two/)).toHaveCount(1);

  await openExport(other);
  await dialogOf(other).getByRole('radio', { name: 'Drawing (SVG)' }).click();
  const svg = (await download(other)).bytes.toString();

  const [, color] = /<text[^>]* fill="([^"]*)"[^>]*>one two<\/text>/.exec(svg) ?? [];
  expect(color?.toLowerCase()).toBe('#3d5a98');
});

test('OBJ-01 AK3: with a size for all words taken back while writing should return to the one before', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Size undone'));
  await expect(writingField(page)).toBeFocused();
  await placeWith(page, 't');
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('one');
  await button(page, 'Text size: 26').click();
  await page.getByRole('button', { name: '56', exact: true }).click();
  await expect(button(page, 'Text size: 56')).toBeVisible();

  await page.keyboard.press('ControlOrMeta+z');

  await expect(button(page, 'Text size: 26')).toBeVisible();
  await expect(writingField(page)).toHaveText('one');
});

import { expect, type Locator, type Page } from '@playwright/test';
import {
  drawFrame,
  objectOn,
  openBoardPage,
  openWithUsualTools,
  showBoard,
  writeNotes,
} from '../board-page.ts';
import { colorAt, colorOn, difference, inkOn, type Color } from '../pixels.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';

const picture = (page: Page): Locator => objectOn(page, /^Image/);
const red: Color = [181, 65, 43];

type SignIn = (
  person: DemoKey,
) => ReturnType<Page['context']> | Promise<ReturnType<Page['context']>>;

interface Drawn {
  readonly width: number;
  readonly height: number;
  /** Share from the left that is red, the rest stays transparent. */
  readonly filled: number;
}

/** Chooses an invented picture, made in the browser. */
async function insertPicture(page: Page, drawn: Drawn): Promise<void> {
  const bytes = await page.evaluate(async ({ width, height, filled }) => {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('No canvas to draw on');
    context.fillStyle = 'rgb(181, 65, 43)';
    context.fillRect(0, 0, width * filled, height);
    return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
  }, drawn);
  const chooser = page.waitForEvent('filechooser');
  await insert(page, 'Image');
  const file = { name: 'ladder.png', mimeType: 'image/png', buffer: Buffer.from(bytes) };
  await (await chooser).setFiles(file);
}

async function insert(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

async function open(signIn: SignIn, baseURL: string | undefined, name: string): Promise<Page> {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, name));
  await writeNotes(page, 'One');
  return page;
}

async function expectRed(page: Page): Promise<void> {
  await expect(picture(page)).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(async () => difference(await colorOn(picture(page), 0.125, 0.5), red), {
      timeout: 15_000,
    })
    .toBeLessThan(6);
}

for (const [name, drawn] of [
  ['small', { width: 300, height: 200, filled: 1 }],
  ['larger than 4,096 pixels', { width: 5_000, height: 3_000, filled: 1 }],
  ['partly transparent', { width: 300, height: 200, filled: 0.25 }],
] as const) {
  test(`OBJ-07 AK1: with a picture that is ${name} should draw it at once, after a reload and for others`, async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Colours', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'One');

    await insertPicture(page, drawn);
    await expectRed(page);
    await showBoard(page, board);
    await expectRed(page);
    const other = await openBoardPage(jonas, board);

    await expectRed(other);
    const right = await colorOn(picture(other), 0.75, 0.5);
    const box = await picture(other).boundingBox();
    const paper = await colorAt(other, (box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) - 30);
    if (drawn.filled === 1) expect(difference(right, red)).toBeLessThan(6);
    else expect(difference(right, paper)).toBeLessThan(6);
  });
}

test('OBJ-12 AK1: with a sticker inserted should draw it in colour', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Sticker');
  await insert(page, 'Sticker');
  await page.keyboard.type('rocket');
  await page.keyboard.press('Enter');
  const sticker = objectOn(page, /^Sticker:/);
  await expect(sticker).toBeVisible();

  await page.keyboard.press('Escape');

  await expect.poll(async () => (await inkOn(sticker)).colour).toBeGreaterThan(130);
});

test('OBJ-12 AK2: with a link card inserted should draw what it says', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Link');
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.keyboard.type('https://example.com/plan');

  await page.keyboard.press('Enter');

  const card = objectOn(page, /^Link card:/);
  await expect(card).toBeVisible();
  await expect.poll(async () => (await inkOn(card)).darkness).toBeGreaterThan(150);
});

test('OBJ-06 AK1: with a line drawn should show it, also after a reload', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Line');
  const page = await openWithUsualTools(mira, board);
  await writeNotes(page, 'One');
  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  await page.mouse.move(150, 200);
  await page.mouse.down();
  await page.mouse.move(400, 260, { steps: 10 });
  await page.mouse.up();
  const line = objectOn(page, /^Stroke/);
  await expect(line).toHaveCount(1);
  await expect.poll(async () => (await inkOn(line)).darkness).toBeGreaterThan(150);

  await showBoard(page, board);

  await expect(line).toHaveCount(1);
  await expect.poll(async () => (await inkOn(line)).darkness).toBeGreaterThan(150);
});

/** Writing is dark, everything the board draws in place of something missing is light. */
const written = 150;

for (const [block, object] of [
  ['Table', /^Table:/],
  ['Card', /^Card:/],
  ['Kanban board', /^Kanban board:/],
  ['Mind map', /^Mind map topic:/],
  ['Swimlanes', /^Swimlanes/],
] as const) {
  test(`ZFL-15 AK1: with this inserted should draw what is written in it: ${block}`, async ({
    signIn,
    baseURL,
  }) => {
    const page = await open(signIn, baseURL, 'Blocks');
    await insert(page, block);
    await expect(page.getByRole('textbox', { name: object })).toBeFocused();

    await page.keyboard.type('Garden');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await expect
      .poll(async () => (await inkOn(objectOn(page, object))).darkness)
      .toBeGreaterThan(written);
  });
}

test('ZFL-15 AK1: with notes, a stack and a figure should draw paper, writing and person', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Paper'));
  await writeNotes(page, 'Bread', 'Milk');
  const note = objectOn(page, /^Note, Straw: Bread/);
  await expect.poll(async () => (await inkOn(note)).darkness).toBeGreaterThan(written);
  expect((await inkOn(note)).colour).toBeGreaterThan(60);
  await page.getByRole('button', { name: '1 person here, show all' }).click();
  await page.getByRole('button', { name: /^More for Mira/ }).click();
  await page.getByRole('menuitem', { name: 'Put on the board' }).click();
  const figure = objectOn(page, /^Figure of Mira/);
  await expect.poll(async () => (await inkOn(figure)).colour).toBeGreaterThan(60);
  await page.keyboard.press('Escape');

  await note.click({ force: true });
  await objectOn(page, /^Note, Straw: Milk/).click({ force: true, modifiers: ['Shift'] });
  await page
    .getByRole('toolbar', { name: 'Selected objects' })
    .getByRole('button', { name: 'Arrange' })
    .click();
  await page.getByRole('button', { name: 'Stack notes' }).click();

  const stack = objectOn(page, /^Stack of 2 notes/);
  await expect(stack).toBeVisible();
  await expect.poll(async () => (await inkOn(stack)).darkness).toBeGreaterThan(written);
});

test('ZFL-15 AK1: with a text, a shape, a frame and a connector should draw each of them', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Shapes');
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await page.mouse.click(120, 160);
  await page.keyboard.type('Ladder');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await page.mouse.click(300, 300);
  await page.keyboard.type('Yard');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await drawFrame(page, { x: 900, y: 200, title: 'Agreed' });
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await page.mouse.move(900, 460);
  await page.mouse.down();
  await page.mouse.move(1100, 540, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  for (const [object, around] of [
    [/^Text: Ladder/, 0],
    [/^Rectangle: Yard/, 0],
    [/^Frame: Agreed/, 40],
    [/^Connector/, 4],
  ] as const) {
    await expect
      .poll(async () => (await inkOn(objectOn(page, object), around)).darkness, {
        message: String(object),
      })
      .toBeGreaterThan(written);
  }
});

test('OBJ-06 AK3: with the marker drawn over a text should colour it and leave it readable', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Marked');
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await page.mouse.click(160, 200);
  await page.keyboard.type('Ladder');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const text = objectOn(page, /^Text: Ladder/);
  await expect.poll(async () => (await inkOn(text)).darkness).toBeGreaterThan(written);
  const before = await inkOn(text);
  const box = await text.boundingBox();
  if (box === null) throw new Error('The text is not visible');

  await page.keyboard.press('Shift+P');
  await page.mouse.move(box.x - 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 20, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();

  await expect(objectOn(page, /^Stroke/)).toHaveCount(1);
  await expect.poll(async () => (await inkOn(text)).colour - before.colour).toBeGreaterThan(40);
  expect((await inkOn(text)).darkness).toBeGreaterThan(before.darkness - 20);
});

test('BRD-06 AK1: with the templates open should show a different picture of the content on each card', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Cards');
  await insert(page, 'Template');
  // Those that others have saved meanwhile may look the same.
  const cards = page
    .getByRole('dialog', { name: 'Templates' })
    .getByRole('listitem')
    .filter({ hasNot: page.getByRole('button', { name: 'Delete' }) });
  await expect(cards.first()).toBeVisible();

  const pictures = await cards.evaluateAll((all) =>
    all.map((card) => card.querySelector('svg')?.innerHTML ?? ''),
  );

  expect(pictures.length).toBeGreaterThan(5);
  expect(pictures).not.toContain('');
  expect(new Set(pictures).size).toBe(pictures.length);
  const [first] = await cards.locator('svg').all();
  if (first === undefined) throw new Error('The first card has no picture');
  await expect.poll(async () => (await inkOn(first)).colour).toBeGreaterThan(20);
});

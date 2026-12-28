import { expect, type Locator, type Page } from '@playwright/test';
import { leaveFirstNote, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';

interface Area {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });

async function insert(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

/** The place of an element that no longer moves. */
async function areaOf(element: Locator): Promise<Area> {
  let before = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await element.boundingBox());
      const isSettled = now !== 'null' && now === before;
      before = now;
      return isSettled;
    })
    .toBe(true);
  const area = await element.boundingBox();
  if (area === null) throw new Error('The element is not visible');
  return area;
}

function overlap(a: Area, b: Area): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

const contents = [
  ['Table', /^Table/],
  ['Kanban board', /^Kanban/],
  ['Swimlanes', /^Swimlanes/],
] as const;

for (const width of [1280, 390]) {
  for (const [name, pattern] of contents) {
    test(`OBJ-13 AK1: with "${name}" inserted at ${String(width)} px should leave it free of its bar`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Room'));
      await page.setViewportSize({ width, height: width === 390 ? 844 : 720 });
      await writeNotes(page, 'One');

      await insert(page, name);
      await page.keyboard.type('Garden');
      await page.keyboard.press('Escape');

      const [placed, object] = [await areaOf(bar(page)), await areaOf(objectOn(page, pattern))];
      expect(overlap(placed, object)).toBe(false);
    });
  }
}

test('OBJ-13 AK1: with an object that fills the view should leave its title free', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Full'));
  await writeNotes(page, 'One');
  await insert(page, 'Kanban board');
  await page.keyboard.type('Garden');
  await page.keyboard.press('Escape');
  const small = await areaOf(objectOn(page, /^Kanban/));

  await page.getByRole('button', { name: 'Zoom in' }).click();

  await expect
    .poll(async () => (await areaOf(objectOn(page, /^Kanban/))).height)
    .toBeGreaterThan(small.height);
  const [placed, object] = [await areaOf(bar(page)), await areaOf(objectOn(page, /^Kanban/))];
  expect(overlap(placed, { ...object, height: 40 })).toBe(false);
  expect(overlap(placed, await areaOf(page.getByRole('toolbar', { name: 'Tools' })))).toBe(false);
});

test('PER-02 AK2: with a text beside the toolbar at the lower edge should stand close above it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Corner'));
  await page.setViewportSize({ width: 1180, height: 820 });
  await leaveFirstNote(page);
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await page.mouse.click(40, 780);
  await page.keyboard.type('Below');

  const placed = await areaOf(page.getByRole('toolbar', { name: 'Text formatting' }));
  const text = await areaOf(objectOn(page, /Below/));

  expect(text.y - placed.y - placed.height).toBeGreaterThanOrEqual(0);
  expect(text.y - placed.y - placed.height).toBeLessThan(120);
  expect(overlap(placed, await areaOf(page.getByRole('toolbar', { name: 'Tools' })))).toBe(false);
});

test('PER-02 AK2: with several notes selected that fill the height should stand between them', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'High'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await leaveFirstNote(page);
  const notes = [
    ['One', 250, 200],
    ['Two', 550, 200],
    ['Three', 850, 200],
    ['Four', 400, 560],
  ] as const;
  for (const [text, x, y] of notes) {
    await page.getByRole('button', { name: 'Note', exact: true }).click();
    await page.mouse.click(x, y);
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
  }

  await page.keyboard.press('ControlOrMeta+a');

  await expect(bar(page).getByRole('button', { name: 'Arrange' })).toBeVisible();
  const placed = await areaOf(bar(page));
  const covered: string[] = [];
  for (const [text] of notes) {
    if (overlap(placed, await areaOf(objectOn(page, `Note, Straw: ${text}`)))) covered.push(text);
  }
  expect(covered).toEqual([]);
});

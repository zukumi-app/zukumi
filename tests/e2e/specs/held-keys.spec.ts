import { expect, type Locator, type Page } from '@playwright/test';
import {
  expectAt,
  objectOn,
  openWithUsualTools,
  settledCenterOf,
  showUnitsAsPixels,
  writeNotes,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { objectsIn, propsIn } from '../answers.ts';

const connector = (page: Page): Locator => objectOn(page, /^Connector/);
const stroke = (page: Page): Locator => objectOn(page, /^Stroke/);
const selectionBar = (page: Page): Locator =>
  page.getByRole('toolbar', { name: 'Selected objects' });

type Place = readonly [x: number, y: number];

/** Leaves the button pressed. */
async function hold(page: Page, [x, y]: Place, to: Place): Promise<void> {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
}

interface Lines {
  readonly start: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
}

/** How far the only connector runs across and down, as the server has saved it. */
async function wayOn(page: Page, board: string): Promise<{ across: number; down: number } | null> {
  const response = await page.request.get(`/api/boards/${board}/document`);
  const [line] = propsIn<Lines>(await objectsIn(response), 'connector', ['start', 'end']);
  if (line === undefined) return null;
  return { across: line.end.x - line.start.x, down: line.end.y - line.start.y };
}

async function sizeOf(line: Locator): Promise<{ width: number; height: number }> {
  return (await line.boundingBox()) ?? { width: NaN, height: NaN };
}

test('OBJ-04 AK23: with Shift held should draw a connector and lead its end in steps of 45 degrees', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Straight');
  const page = await openWithUsualTools(mira, board);
  await writeNotes(page, 'One');
  await page.keyboard.press('Escape');
  await showUnitsAsPixels(page);
  await page.keyboard.press('l');

  await page.keyboard.down('Shift');
  await hold(page, [120, 150], [320, 170]);
  await page.mouse.up();
  await page.keyboard.up('Shift');

  await expect(connector(page)).toHaveCount(1);
  await expect.poll(() => wayOn(page, board)).toEqual({ across: 200, down: 0 });

  await page.keyboard.down('Shift');
  await hold(page, [320, 150], [240, 290]);
  await page.mouse.up();
  await page.keyboard.up('Shift');

  await expect.poll(() => wayOn(page, board)).toEqual({ across: 130, down: 130 });
});

for (const [tool, key, thickest] of [
  ['pen', 'p', 4],
  ['marker', 'Shift+p', 24],
] as const) {
  test(`OBJ-06 AK5: with Shift held should draw straight lines with the ${tool}`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Straight'));
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');
    await page.keyboard.press(key);

    await page.keyboard.down('Shift');
    await hold(page, [120, 150], [320, 210]);
    await page.mouse.up();
    await hold(page, [120, 400], [260, 280]);
    await page.mouse.up();
    await page.keyboard.up('Shift');

    await expect(stroke(page)).toHaveCount(2);
    const [level, rising] = [stroke(page).first(), stroke(page).last()];
    await expect.poll(async () => (await sizeOf(level)).height).toBeLessThanOrEqual(thickest);
    expect((await sizeOf(level)).width).toBeGreaterThan(200);
    const { width, height } = await sizeOf(rising);
    expect(width).toBeGreaterThan(130);
    expect(Math.abs(width - height)).toBeLessThanOrEqual(1);
  });
}

test('OBJ-06 AK5: with Shift pressed while the pointer rests should straighten the line at once', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'At rest'));
  await writeNotes(page, 'One');
  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  const seen = async (): Promise<string> =>
    (await page.screenshot({ clip: { x: 100, y: 130, width: 260, height: 80 } })).toString(
      'base64',
    );
  await hold(page, [120, 150], [320, 190]);
  const crooked = await seen();

  await page.keyboard.down('Shift');

  await expect.poll(seen).not.toBe(crooked);
  await page.keyboard.up('Shift');
  await expect.poll(seen).toBe(crooked);
  await page.mouse.up();
});

for (const key of ['Shift', 'ControlOrMeta'] as const) {
  test(`ZFL-04 AK2: with ${key} held should add what the marquee touches to the selection`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Marquee'));
    await writeNotes(page, 'One', 'Two', 'Three');
    await page.keyboard.press('Escape');
    const boxes = await Promise.all(
      ['One', 'Two', 'Three'].map((text) => objectOn(page, `Note, Straw: ${text}`).boundingBox()),
    );
    const [one, two, three] = boxes.map((box) => box ?? { x: NaN, y: NaN, width: 0, height: 0 });
    if (one === undefined || two === undefined || three === undefined) throw new Error('No notes');
    const below = one.y + one.height + 40;
    await hold(page, [one.x + 20, below], [one.x + 60, one.y + 60]);
    await page.mouse.up();

    await page.keyboard.down(key);
    await hold(page, [two.x + 20, below], [three.x + 60, two.y + 60]);
    await page.mouse.up();
    await page.keyboard.up(key);

    await expect(selectionBar(page)).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(page.getByText('3 objects deleted.')).toBeVisible();
  });
}

for (const from of ['the start', 'the middle'] as const) {
  test(`ZFL-07 AK2: with Ctrl or ⌘ held from ${from} of a drag should not snap`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Free'));
    await writeNotes(page, 'One', 'Two');
    await page.keyboard.press('Escape');
    const two = objectOn(page, 'Note, Straw: Two');
    const { x, y } = await settledCenterOf(two);

    // Close enough to the height of the other note to snap back to it.
    await hold(page, [x, y], [x + 90, y + 3]);
    await page.mouse.up();
    await expectAt(two, x + 90, y);
    await page.keyboard.press('ControlOrMeta+z');
    await expectAt(two, x, y);

    if (from === 'the start') await page.keyboard.down('ControlOrMeta');
    await hold(page, [x, y], [x + 90, y + 3]);
    if (from === 'the middle') await page.keyboard.down('ControlOrMeta');
    await page.mouse.up();
    await page.keyboard.up('ControlOrMeta');

    await expect.poll(async () => Math.round((await settledCenterOf(two)).y - y)).toBe(3);
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
}

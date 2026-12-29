import { expect, type Locator, type Page } from '@playwright/test';
import {
  chooseWithin,
  objectOn,
  openWithUsualTools,
  showUnitsAsPixels,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { objectsIn, propsIn } from '../answers.ts';
import { boxOf } from '../support/layout.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const connector = (page: Page): Locator => objectOn(page, /^Connector/);

async function placeEllipse(page: Page, x: number, y: number, text: string): Promise<void> {
  await page.keyboard.press('o');
  await page.mouse.move(x - 90, y - 60);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 60, { steps: 4 });
  await page.mouse.up();
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, `Ellipse: ${text}`)).toBeVisible();
}

/** Two ellipses on one level, 180 wide, with a selected connector from 290 to 350 between them. */
async function connectEllipses(page: Page): Promise<void> {
  await writeNotes(page, 'One');
  await showUnitsAsPixels(page);
  await placeEllipse(page, 200, 300, 'First');
  await placeEllipse(page, 440, 300, 'Second');
  await page.keyboard.press('l');
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await page.mouse.move(440, 300, { steps: 8 });
  await page.mouse.up();
  await expect(connector(page)).toHaveCount(1);
  await expect.poll(() => heightOf(page)).toBeLessThan(4);
}

/** Between both ends of the connector. */
async function heightOf(page: Page): Promise<number> {
  return (await connector(page).boundingBox())?.height ?? NaN;
}

interface Line {
  end: { anchor: { x: number; y: number } | null };
  color: string;
  bend: number;
  strokeWidth: number;
  locked: boolean;
}

/** The connectors as the server has saved them, from the oldest to the newest. */
async function connectorsOn(page: Page, board: string): Promise<readonly Line[]> {
  const response = await page.request.get(`/api/boards/${board}/document`);
  const objects = await objectsIn(response);
  const byAge = objects.toSorted((a, b) => (a.createdSeq ?? 0) - (b.createdSeq ?? 0));
  return propsIn<Line>(byAge, 'connector', ['end', 'color', 'bend', 'strokeWidth', 'locked']);
}

/** Lays an ellipse from below onto the connector between the two others. */
async function dropStep(page: Page): Promise<void> {
  // While the connector is selected, letters are written on it.
  await page.keyboard.press('Escape');
  await placeEllipse(page, 320, 470, 'Step');
  await page.mouse.move(320, 470);
  await page.mouse.down();
  await page.mouse.move(320, 300, { steps: 8 });
}

/** A second one between the same two ellipses, on top of the first. */
async function connectAgain(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await page.mouse.move(440, 300, { steps: 8 });
  await page.mouse.up();
  await expect(connector(page)).toHaveCount(2);
  await page.keyboard.press('Escape');
}

test('OBJ-04 AK12: with two connectors between the same objects should lie on each other and be chosen in turn', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Same line');
  const page = await openWithUsualTools(mira, board);
  await connectEllipses(page);
  await connectAgain(page);
  const boxes = await Promise.all((await connector(page).all()).map((line) => line.boundingBox()));
  expect(boxes[0]).toEqual(boxes[1]);
  const color = async (name: string) => {
    await bar(page)
      .getByRole('button', { name: /^Colour/ })
      .click();
    await page.getByRole('button', { name, exact: true }).click();
    await page.keyboard.press('Escape');
  };

  await page.mouse.click(320, 300);
  await color('Blue');
  // Whatever the person does in between ends a double click.
  await page.keyboard.press('Shift');
  await page.mouse.click(320, 300);
  await color('Brick');

  await expect
    .poll(async () => (await connectorsOn(page, board)).map(({ color: saved }) => saved))
    .toEqual(['brick', 'blue']);
});

test('OBJ-04 AK12: with an end taken elsewhere on the edge should keep it there and the other in the middle', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Own place');
  const page = await openWithUsualTools(mira, board);
  await connectEllipses(page);
  await connectAgain(page);
  await page.mouse.click(306, 300);

  // From the middle of the left side up along the outline.
  await page.mouse.move(350, 300);
  await page.mouse.down();
  await page.mouse.move(380, 240, { steps: 8 });
  await page.mouse.up();

  await expect
    .poll(async () => (await connectorsOn(page, board)).map(({ end }) => end.anchor !== null))
    .toEqual([false, true]);
  await page.reload();
  await expect(connector(page)).toHaveCount(2);
  const heights = await Promise.all(
    (await connector(page).all()).map(async (line) => (await line.boundingBox())?.height ?? NaN),
  );
  expect(Math.min(...heights)).toBeLessThan(4);
  expect(Math.max(...heights)).toBeGreaterThan(20);
});

test('OBJ-04 AK15: with a shape dropped on a connector should split it, and take it back in one step', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Dropped step'));
  await connectEllipses(page);

  await dropStep(page);
  await page.mouse.up();

  await expect(connector(page)).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(connector(page)).toHaveCount(1);
  await expect(objectOn(page, 'Ellipse: Step')).toBeVisible();
});

test('OBJ-04 AK15: with Ctrl or ⌘ held while letting go should leave the connector whole', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Kept whole'));
  await connectEllipses(page);

  await dropStep(page);
  await page.keyboard.down('ControlOrMeta');
  await page.mouse.up();
  await page.keyboard.up('ControlOrMeta');

  await expect
    .poll(async () => (await objectOn(page, 'Ellipse: Step').boundingBox())?.y ?? NaN)
    .toBeLessThan(300);
  await expect(connector(page)).toHaveCount(1);
});

test('OBJ-04 AK16: with the menu of a connector should insert a step with room around it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Inserted step'));
  await connectEllipses(page);

  await bar(page).getByRole('button', { name: 'More', exact: true }).click();
  await chooseWithin(page, 'Connector', 'Insert step');
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Between');
  await page.keyboard.press('Escape');

  await expect(connector(page)).toHaveCount(2);
  const ellipse = (name: string) => boxOf(objectOn(page, `Ellipse: ${name}`));
  const [first, between, second] = [
    await ellipse('First'),
    await ellipse('Between'),
    await ellipse('Second'),
  ];
  expect(between.x).toBeGreaterThan(first.x + first.width);
  expect(second.x).toBeGreaterThan(between.x + between.width);
});

test('OBJ-04 AK12: with an end clicked should move it with the arrow keys, and take it back in one step', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'One end'));
  await connectEllipses(page);

  await page.mouse.click(350, 300);
  await page.keyboard.press('Shift+ArrowDown');

  await expect.poll(() => heightOf(page)).toBeGreaterThan(5);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => heightOf(page)).toBeLessThan(4);
});

test('OBJ-04 AK12, BAR-03: with the menu should choose an end for the arrow keys', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'From the menu'));
  await connectEllipses(page);

  await bar(page).getByRole('button', { name: 'More', exact: true }).click();
  await chooseWithin(page, 'Connector', 'Move start with arrow keys');
  await page.keyboard.press('Shift+ArrowUp');

  await expect.poll(() => heightOf(page)).toBeGreaterThan(5);
});

test('OBJ-04 AK13: with the direction turned in the bar should save one step', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Other way'));
  await connectEllipses(page);
  await expectAccessible(page);
  const names = await bar(page)
    .getByRole('button')
    .evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')));
  const start = names.indexOf('Start');
  expect(names.slice(start, start + 3)).toEqual(['Start', 'Swap line ends', 'End']);

  await bar(page).getByRole('button', { name: 'Swap line ends' }).click();
  await page.keyboard.press('ControlOrMeta+z');

  // Without a step of its own the connector itself would be gone now.
  await expect(connector(page)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(connector(page)).toHaveCount(0);
});

test('OBJ-04 AK5: with a short line above the tools should leave both its ends within reach', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Free ends'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await writeNotes(page, 'One');
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await page.mouse.move(100, 650);
  await page.mouse.down();
  await page.mouse.move(300, 700, { steps: 8 });
  await page.mouse.up();
  await expect(bar(page)).toBeVisible();

  // From the start, which would do nothing with the bar on top of it.
  await page.mouse.move(100, 650);
  await page.mouse.down();
  await page.mouse.move(100, 450, { steps: 8 });
  await page.mouse.up();

  await expect.poll(() => heightOf(page)).toBeGreaterThan(200);
});

const barButton = (page: Page, name: string) =>
  bar(page).getByRole('button', { name, exact: true });
const dialogChoice = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('button', { name, exact: true });

async function chooseEnds(page: Page): Promise<void> {
  await barButton(page, 'Start').click();
  await expect(dialogChoice(page, 'No tip')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(dialogChoice(page, 'Arrow')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(barButton(page, 'Swap line ends')).toBeDisabled();
  await expect(barButton(page, 'Start')).toBeFocused();
  await barButton(page, 'End').click();
  const tips = page.getByRole('dialog').getByRole('button');
  await expect(tips).toHaveCount(4);
  for (const [index, name] of ['No tip', 'Arrow', 'Triangle', 'Dot'].entries()) {
    await expect(tips.nth(index)).toHaveAccessibleName(name);
  }
  await dialogChoice(page, 'Dot').click();
  await expect(barButton(page, 'Swap line ends')).toBeEnabled();
}

async function chooseLine(page: Page): Promise<void> {
  await barButton(page, 'Line').click();
  await expect(dialogChoice(page, 'Right-angled')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(dialogChoice(page, '1 px')).toBeFocused();
  await dialogChoice(page, '4 px').click();
  await dialogChoice(page, 'Dashed').click();
  for (const name of ['Straight', '4 px', 'Dashed']) {
    await expect(dialogChoice(page, name)).toHaveAttribute('aria-pressed', 'true');
  }
  await page.keyboard.press('Escape');
  await expect(barButton(page, 'Line')).toBeFocused();
  await barButton(page, 'Colour').click();
  await dialogChoice(page, 'Brick').click();
  await expect(dialogChoice(page, 'Brick')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
}

test('OBJ-04 AK5: with a selected connector should compare line styles and start its label', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Line choices');
  const page = await openWithUsualTools(mira, board);
  await page.setViewportSize({ width: 640, height: 844 });
  await connectEllipses(page);

  await chooseEnds(page);
  await chooseLine(page);
  await expect.poll(() => connectorsOn(page, board)).toMatchObject([{ color: 'brick' }]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(barButton(page, 'Delete')).toBeHidden();
  await expect(barButton(page, 'Add text')).toBeVisible();
  expect(await bar(page).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );
  await barButton(page, 'More').click();
  await expect(page.getByRole('menuitem', { name: /^Lock/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Delete/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await barButton(page, 'Add text').click();
  await expect(writingField(page)).toBeFocused();
});

test('OBJ-04 AK10: with a number entered as bend should bend the connector and set it back', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Bend');
  const page = await openWithUsualTools(mira, board);
  await connectEllipses(page);
  await bar(page).getByRole('button', { name: 'Line', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Curved' }).click();
  await page.keyboard.press('Escape');
  await bar(page).getByRole('button', { name: 'More', exact: true }).click();
  await chooseWithin(page, 'Connector', 'Bend …');
  const bend = page.getByRole('spinbutton', { name: 'Bend' });
  await expect(bend).toHaveValue('0');

  await bend.fill('40');
  await bend.press('Enter');
  await expect.poll(() => connectorsOn(page, board)).toMatchObject([{ bend: 40 }]);
  await expect.poll(() => heightOf(page)).toBeGreaterThan(20);
  await page.getByRole('button', { name: 'Automatic' }).click();

  await expect.poll(() => connectorsOn(page, board)).toMatchObject([{ bend: 0 }]);
  await expect(bend).toHaveValue('0');
});

test('OBJ-04 AK17: with a locked connector among several should change only the others', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Mixed');
  const page = await openWithUsualTools(mira, board);
  await connectEllipses(page);
  await bar(page).getByRole('button', { name: 'Lock' }).click();
  await page.keyboard.press('Escape');
  await placeEllipse(page, 440, 520, 'Third');
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await page.mouse.move(440, 300);
  await page.mouse.down();
  await page.mouse.move(440, 520, { steps: 8 });
  await page.mouse.up();
  await expect(connector(page)).toHaveCount(2);
  await page.keyboard.press('Escape');
  await connector(page).nth(0).focus();
  await page.keyboard.press('Space');
  await connector(page).nth(1).focus();
  await page.keyboard.press('Shift+Space');

  await bar(page).getByRole('button', { name: 'Colour', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Brick' }).click();

  await expect
    .poll(async () =>
      (await connectorsOn(page, board)).map(({ locked, color }) => [locked, color === 'brick']),
    )
    .toEqual([
      [true, false],
      [false, true],
    ]);
});

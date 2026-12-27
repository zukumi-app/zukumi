import { expect, type Locator, type Page } from '@playwright/test';
import {
  chooseWithin,
  objectOn,
  openWithUsualTools,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const connector = (page: Page): Locator => objectOn(page, /^Connector/);

async function placeEllipse(page: Page, x: number, y: number, text: string): Promise<void> {
  await page.keyboard.press('o');
  await page.mouse.click(x, y);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, `Ellipse: ${text}`)).toBeVisible();
}

/** Two ellipses on one level, 180 wide, with a selected connector from 290 to 350 between them. */
async function connectEllipses(page: Page): Promise<void> {
  await writeNotes(page, 'One');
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
async function connectorsOn(page: Page, board: string): Promise<Line[]> {
  const response = await page.request.get(`/api/boards/${board}/document`);
  const { objects } = (await response.json()) as {
    objects: { kind: string; createdSeq: number; props: Line }[];
  };
  return objects
    .filter(({ kind }) => kind === 'connector')
    .toSorted((one, other) => one.createdSeq - other.createdSeq)
    .map(({ props }) => props);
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

test.describe('connectors at the same side', () => {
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
    const boxes = await Promise.all(
      (await connector(page).all()).map((line) => line.boundingBox()),
    );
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
});

test.describe('steps between two objects', () => {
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
    const boxOf = async (name: string) => await objectOn(page, `Ellipse: ${name}`).boundingBox();
    const [first, between, second] = [
      await boxOf('First'),
      await boxOf('Between'),
      await boxOf('Second'),
    ];
    expect(between?.x).toBeGreaterThan((first?.x ?? NaN) + (first?.width ?? NaN));
    expect(second?.x).toBeGreaterThan((between?.x ?? NaN) + (between?.width ?? NaN));
  });
});

test.describe('ends of connectors', () => {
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

  test('OBJ-04 AK5: with a selected connector should compare line styles and start its label', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Line choices');
    const page = await openWithUsualTools(mira, board);
    await page.setViewportSize({ width: 640, height: 844 });
    await connectEllipses(page);
    const button = (name: string) => bar(page).getByRole('button', { name, exact: true });
    const choice = (name: string) =>
      page.getByRole('dialog').getByRole('button', { name, exact: true });

    await button('Start').click();
    await expect(choice('No tip')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(choice('Arrow')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(button('Swap line ends')).toBeDisabled();
    await expect(button('Start')).toBeFocused();
    await button('End').click();
    const tips = page.getByRole('dialog').getByRole('button');
    await expect(tips).toHaveCount(4);
    for (const [index, name] of ['No tip', 'Arrow', 'Triangle', 'Dot'].entries()) {
      await expect(tips.nth(index)).toHaveAccessibleName(name);
    }
    await choice('Dot').click();
    await expect(button('Swap line ends')).toBeEnabled();

    await button('Line').click();
    await expect(choice('Right-angled')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await expect(choice('1 px')).toBeFocused();
    await choice('4 px').click();
    await choice('Dashed').click();
    for (const name of ['Straight', '4 px', 'Dashed']) {
      await expect(choice(name)).toHaveAttribute('aria-pressed', 'true');
    }
    await page.keyboard.press('Escape');
    await expect(button('Line')).toBeFocused();
    await button('Colour').click();
    await choice('Brick').click();
    await expect(choice('Brick')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect.poll(() => connectorsOn(page, board)).toMatchObject([{ color: 'brick' }]);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(button('Delete')).toBeHidden();
    await expect(button('Add text')).toBeVisible();
    expect(await bar(page).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    await button('More').click();
    await expect(page.getByRole('menuitem', { name: /^Lock/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^Delete/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await button('Add text').click();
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
});

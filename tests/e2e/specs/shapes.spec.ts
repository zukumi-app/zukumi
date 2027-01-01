import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  objectOn,
  openBoardPage,
  showBoard,
  showUnitsAsPixels,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { mod, allShapes, bar, type Place, sizeOf, placeEllipse } from '../support/shapes.ts';
import { objectsIn } from '../answers.ts';

test('OBJ-03, OBJ-14 AK2, AK3, ZFL-10 AK1, BAR-03 AK1: with a shape chosen in the panel should place it and take text at once', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Picker'));
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Shape', exact: true }).click();
  await expect(allShapes(page).getByRole('button')).toHaveCount(15);

  await allShapes(page).getByRole('button', { name: 'Hexagon' }).click();
  await expect(allShapes(page)).toHaveCount(0);
  await page.mouse.click(300, 250);
  await page.keyboard.type('Check');

  await expect(objectOn(page, 'Hexagon: Check')).toBeVisible();
});

test('OBJ-14 AK3: with a double click on a shape should open its text to write on', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Double click'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 250, 'Check');
  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);

  await page.mouse.dblclick(300, 250);

  await expect(writingField(page)).toBeFocused();
  await expect(writingField(page)).toHaveText('Check');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Approve');
  await page.keyboard.press('Escape');
  await expect(objectOn(page, 'Ellipse: Approve')).toBeVisible();
});

test('OBJ-14 AK1: with the tool for shapes should show all shapes, those used last and the connectors', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await mira.newPage();
  await ownPreferences(page, { recentShapes: ['star', 'hexagon'] });
  await showBoard(page, await createBoard(mira, baseURL, 'Picker'));
  await writeNotes(page, 'One');
  const tool = page.getByRole('button', { name: 'Shape', exact: true });
  const picker = page.getByRole('group', { name: 'Choose a shape' });
  const connectors = picker.getByRole('group', { name: 'Connectors' }).getByRole('button');
  await tool.click();

  await expect(allShapes(page).getByRole('button')).toHaveCount(15);
  const recent = picker.getByRole('group', { name: 'Recently used' }).getByRole('button');
  await expect(recent.nth(0)).toHaveAccessibleName('Star');
  await expect(recent.nth(1)).toHaveAccessibleName('Hexagon');
  await expect(connectors).toHaveCount(3);
  await allShapes(page).getByRole('button', { name: 'Cylinder' }).hover();
  await expect(picker.getByText('Cylinder', { exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.mouse.move(200, 200);
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await tool.click();
  await connectors.and(page.getByRole('button', { name: 'Curved' })).click();

  await expect(picker).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Connector', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(
    page
      .getByRole('toolbar', { name: /Connector/ })
      .getByRole('button', { name: 'Curved', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

for (const [way, chosenBy] of [
  ['the search', (page: Page) => page.getByRole('searchbox', { name: 'Search' })],
  ['the entry', (page: Page) => page.getByRole('button', { name: 'Shape', exact: true })],
] as const) {
  test(`OBJ-14 AK10: with Enter on ${way} under the plus should go on in the shapes`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { tools: ['select', 'note'] });
    await showBoard(page, await createBoard(mira, baseURL, 'Shapes by key'));
    await writeNotes(page, 'One');
    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.getByRole('searchbox', { name: 'Search' }).fill('shape');
    await expect(page.getByRole('button', { name: 'Shape', exact: true })).toBeVisible();

    await chosenBy(page).press('Enter');

    const picker = page.getByRole('group', { name: 'Choose a shape' });
    await expect(picker.locator('[aria-pressed=true]').first()).toBeFocused();
  });
}

test('OBJ-14 AK1, AK10: with a connector chosen by key should ask for the objects', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await mira.newPage();
  await ownPreferences(page);
  await showBoard(page, await createBoard(mira, baseURL, 'Picker'));
  await writeNotes(page, 'One', 'Two');
  await page.getByRole('button', { name: 'Shape', exact: true }).press('Enter');
  const connectors = page.getByRole('group', { name: 'Connectors' });

  await connectors.getByRole('button', { name: 'Straight' }).press('Enter');

  await expect(connectors).toHaveCount(0);
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('OBJ-14 AK7: with look and form changed on a shape should give them to the next one', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await mira.newPage();
  await ownPreferences(page, { level: 'advanced' });
  const board = await createBoard(mira, baseURL, 'Same again');
  await showBoard(page, board);
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 250, 'First');
  const choose = async (part: string, value: string) => {
    await bar(page).getByRole('button', { name: part, exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: value, exact: true }).click();
    await page.keyboard.press('Escape');
  };
  await choose('Fill', 'Mint');
  await choose('Outline', '4 px');
  await choose('Text alignment', 'Left');
  await page.keyboard.press('Escape');

  await page.keyboard.press('s');
  await page.mouse.click(300, 500);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Second');
  await page.keyboard.press('Escape');

  await expect(objectOn(page, 'Ellipse: Second')).toBeVisible();
  const look = { variant: 'ellipse', fill: 'mint', strokeWidth: 4, align: 'start' };
  await expect
    .poll(async () => {
      const response = await mira.request.get(`/api/boards/${board}/preview`);
      const objects = await objectsIn(response);
      return objects.filter(({ kind }) => kind === 'shape').map(({ props }) => props);
    })
    .toMatchObject([look, look]);
});

test('ZFL-10 AK1, OBJ-14 AK2: with a shape dragged out of the panel should lie where it was let go', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await mira.newPage();
  // Large letters would make the shape grow, and its middle would move.
  await ownPreferences(page, { toolDefaults: { shape: { fontSize: 18 } } });
  await showBoard(page, await createBoard(mira, baseURL, 'Dragged'));
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Shape', exact: true }).click();
  const from = await centerOf(allShapes(page).getByRole('button', { name: 'Diamond' }));

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y - 40, { steps: 4 });
  await page.mouse.move(300, 250, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.type('Dropped');

  const dropped = objectOn(page, 'Diamond: Dropped');
  await expect(dropped).toBeVisible();
  const { x, y } = await centerOf(dropped);
  expect([Math.round(x), Math.round(y)]).toEqual([300, 250]);
});

test('OBJ-03, OBJ-14 AK2: with a shape drawn should have the size of the drag, with Shift that of a circle', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Drawn'));
  await writeNotes(page, 'One');
  const draw = async (from: Place, to: Place, text: string, isRound = false) => {
    await page.keyboard.press('o');
    if (isRound) await page.keyboard.down('Shift');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    if (isRound) await page.keyboard.up('Shift');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
  };

  await draw({ x: 60, y: 120 }, { x: 200, y: 420 }, 'Free');
  await draw({ x: 260, y: 120 }, { x: 500, y: 140 }, 'Round', true);

  expect(await sizeOf(objectOn(page, 'Ellipse: Free'))).toEqual({ width: 140, height: 300 });
  expect(await sizeOf(objectOn(page, 'Ellipse: Round'))).toEqual({ width: 240, height: 240 });
});

test('OBJ-14 AK11: with more text than fits should grow, and be as before once that is taken back', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Growing'));
  await writeNotes(page, 'One');
  await showUnitsAsPixels(page);
  await placeEllipse(page, 300, 250, 'Short');
  const shape = objectOn(page, /^Ellipse/);
  expect(await sizeOf(shape)).toEqual({ width: 180, height: 120 });

  await page.keyboard.press('Enter');
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(' and then a lot more that has no room in a small ellipse');
  await expect.poll(async () => (await sizeOf(shape)).height).toBeGreaterThan(120);
  await page.keyboard.press('Escape');
  expect((await sizeOf(shape)).width).toBe(180);

  await page.keyboard.press('ControlOrMeta+z');

  await expect.poll(() => sizeOf(shape)).toEqual({ width: 180, height: 120 });
});

test('ZFL-10 AK5, OBJ-14 AK10: with the keyboard alone should choose a shape and place it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keys'));
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Shape', exact: true }).focus();
  await page.keyboard.press('Enter');
  await allShapes(page).getByRole('button', { name: 'Rectangle', exact: true }).focus();

  await page.keyboard.press('ArrowDown');
  await expect(allShapes(page).getByRole('button', { name: 'Parallelogram' })).toBeFocused();
  await expectAccessible(page);
  await page.keyboard.press('Enter');
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Typed');

  await expect(objectOn(page, 'Parallelogram: Typed')).toBeVisible();
});

test('ZFL-10 AK3, OBJ-14 AK2: with Escape should put the shape tool away and leave nothing', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Escape'));
  await writeNotes(page, 'One');
  const shape = page.getByRole('button', { name: 'Shape', exact: true });
  await shape.click();

  await page.keyboard.press('Escape');

  await expect(allShapes(page)).toHaveCount(0);
  await expect(shape).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('application').getByRole('group')).toHaveCount(1);
});

test('OBJ-05: with the frame tool should draw a frame and write its title', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Frame'));
  await writeNotes(page, 'One');

  await page.keyboard.press('f');
  await page.mouse.move(80, 140);
  await page.mouse.down();
  await page.mouse.move(380, 340, { steps: 5 });
  await page.mouse.up();
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Ideas');
  await page.keyboard.press('Escape');

  await expect(objectOn(page, 'Frame: Ideas')).toBeVisible();
});

test('BAR-01 AK1, BAR-04 AK2: with a panel of the bar opened by keyboard should begin at what is chosen and follow the arrow keys', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Arrows'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 250, 'Two');
  const fill = bar(page).getByRole('button', { name: 'Fill', exact: true });
  const mint = page.getByRole('dialog').getByRole('button', { name: 'Mint', exact: true });
  await fill.click();
  await mint.click();
  await page.keyboard.press('Escape');
  await expect(fill).toHaveAccessibleDescription('Mint');

  await fill.press('Enter');
  await expect(mint).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(mint).not.toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(mint).toBeFocused();
});

test('OBJ-03 AK1: with a shape and a note selected should colour both', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Mixed'));
  await writeNotes(page, 'One');
  await placeEllipse(page, 300, 250, 'Two');
  await page.keyboard.press(`${mod}+a`);

  await bar(page).getByRole('button', { name: 'Fill' }).click();
  await page.getByRole('group', { name: 'Fill' }).getByRole('button', { name: 'Mint' }).click();

  await expect(objectOn(page, 'Note, Mint: One')).toBeVisible();
});

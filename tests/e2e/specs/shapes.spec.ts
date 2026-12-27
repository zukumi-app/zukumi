import { expect, type Locator, type Page } from '@playwright/test';
import {
  chooseWithin,
  centerOf,
  clickObject,
  expectAt,
  moveLikeAHand,
  objectOn,
  openBoardPage,
  settledCenterOf,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

const allShapes = (page: Page): Locator => page.getByRole('group', { name: 'All shapes' });
const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });

interface Place {
  readonly x: number;
  readonly y: number;
}

async function sizeOf(object: Locator): Promise<{ width: number; height: number }> {
  const box = await object.boundingBox();
  if (box === null) throw new Error('The object is not visible');
  return { width: Math.round(box.width), height: Math.round(box.height) };
}

/** Puts an ellipse with text at a place on the canvas and leaves it selected. */
async function placeEllipse(page: Page, x: number, y: number, text: string): Promise<void> {
  await page.keyboard.press('o');
  await page.mouse.click(x, y);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, `Ellipse: ${text}`)).toBeVisible();
}

test.describe('shapes', () => {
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
    await ownPreferences(page);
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
        const { objects } = (await response.json()) as {
          objects: { kind: string; props: object }[];
        };
        return objects.filter(({ kind }) => kind === 'shape').map(({ props }) => props);
      })
      .toMatchObject([look, look]);
  });

  test('ZFL-10 AK1, OBJ-14 AK2: with a shape dragged out of the panel should lie where it was let go', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Dragged'));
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

  test('ZFL-16 AK1, OBJ-14 AK9: with a shape duplicated should copy its text, and take it back in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Duplicate'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 300, 250, 'Twice');

    await page.keyboard.press(`${mod}+d`);
    await expect(objectOn(page, 'Ellipse: Twice')).toHaveCount(2);
    await page.keyboard.press(`${mod}+z`);

    await expect(objectOn(page, 'Ellipse: Twice')).toHaveCount(1);
  });

  test('ZFL-16 AK2, OBJ-14 AK9: with a shape copied should paste it under the pointer on another board', async ({
    signIn,
    baseURL,
    browserName,
  }) => {
    const mira = await signIn('mira');
    if (browserName === 'chromium') {
      await mira.grantPermissions(['clipboard-read', 'clipboard-write']);
    }
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'From'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 300, 250, 'Travels');
    await page.keyboard.press(`${mod}+c`);
    const other = await openBoardPage(mira, await createBoard(mira, baseURL, 'To'));
    await writeNotes(other, 'Two');

    await other.mouse.move(320, 240);
    await other.keyboard.press(`${mod}+v`);

    const pasted = objectOn(other, 'Ellipse: Travels');
    await expect(pasted).toBeVisible();
    const { x, y } = await centerOf(pasted);
    expect([Math.round(x), Math.round(y)]).toEqual([320, 240]);
  });

  test('ZFL-16 AK2: with a shape pasted where it lies should not hide the original', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Same place'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 300, 250, 'Again');
    await page.keyboard.press(`${mod}+c`);

    await page.keyboard.press(`${mod}+v`);
    await expect(objectOn(page, 'Ellipse: Again')).toHaveCount(2);
    await page.keyboard.press(`${mod}+v`);
    await expect(objectOn(page, 'Ellipse: Again')).toHaveCount(3);

    const places = await Promise.all(
      (await objectOn(page, 'Ellipse: Again').all()).map((one) => centerOf(one)),
    );
    expect(new Set(places.map(({ x }) => Math.round(x))).size).toBe(3);
  });

  test('ZFL-08 AK1, OBJ-14 AK8: with shapes selected should line them up from the bar', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Align'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 200, 'First');
    await placeEllipse(page, 300, 420, 'Second');
    await page.keyboard.press(`${mod}+a`);

    await bar(page).getByRole('button', { name: 'Arrange' }).click();
    await page.getByRole('button', { name: 'Align left' }).click();

    await expect
      .poll(async () => {
        const [first, second] = await Promise.all(
          ['Ellipse: First', 'Ellipse: Second'].map((name) => objectOn(page, name).boundingBox()),
        );
        return Math.round((first?.x ?? 0) - (second?.x ?? 1));
      })
      .toBe(0);
  });

  test('ZFL-08 AK6: with "Send to back" chosen from the menu should lie below everything else', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Layers'));
    await writeNotes(page, 'One');
    const note = objectOn(page, 'Note, Straw: One');
    const { x, y } = await settledCenterOf(note);
    await placeEllipse(page, x, y, 'Cover');
    await page.mouse.click(x, y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Arrange', exact: true }).click();
    const entry = page.getByRole('menuitem', { name: 'Send to back' });
    await moveLikeAHand(page, entry);

    await entry.click();

    await page.keyboard.press('Escape');
    await expect(bar(page)).toHaveCount(0);
    await page.mouse.click(x, y);
    await expect(note).toHaveAttribute('aria-current', 'true');
  });

  test('ZFL-08 AK5, OBJ-14 AK8: with a grid should show it first and take it back in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Grid'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 200, 'First');
    await placeEllipse(page, 320, 420, 'Second');
    const second = objectOn(page, 'Ellipse: Second');
    const before = await centerOf(second);
    await page.keyboard.press(`${mod}+a`);

    await bar(page).getByRole('button', { name: 'Arrange' }).click();
    // The handle beside the selection has the same name.
    await page.getByRole('dialog').getByRole('button', { name: 'Arrange as grid' }).click();
    const grid = page.getByRole('group', { name: 'Arrange as grid' });
    await expect(grid.getByText('2 columns')).toBeVisible();
    await expectAccessible(page);
    await grid.getByRole('button', { name: 'Fewer columns' }).click();
    await expect(grid.getByText('1 column')).toBeVisible();
    expect(await centerOf(second)).toEqual(before);
    await grid.getByRole('button', { name: 'Apply' }).click();

    await expect(grid).toHaveCount(0);
    await expect.poll(async () => (await centerOf(second)).x).not.toBe(before.x);
    await page.keyboard.press(`${mod}+z`);
    await expect.poll(async () => (await centerOf(second)).x).toBe(before.x);
  });

  test('OBJ-05 AK4: with a frame around the selection should write its title and keep the objects', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Around'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 250, 'Inside');
    const before = await centerOf(objectOn(page, 'Ellipse: Inside'));

    await bar(page).getByRole('button', { name: 'More', exact: true }).click();
    await chooseWithin(page, 'Arrange', 'Frame around selection');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Group work');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Frame: Group work')).toBeVisible();
    expect(await centerOf(objectOn(page, 'Ellipse: Inside'))).toEqual(before);
  });

  test('ZFL-09 AK1: with a shape locked should keep its look and offer to unlock it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Lock'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 300, 250, 'Fixed');

    await bar(page).getByRole('button', { name: 'Lock' }).click();

    await expect(bar(page).getByRole('button', { name: 'Fill' })).toHaveCount(0);
    await expect(bar(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await bar(page).getByRole('button', { name: 'Unlock' }).click();
    await expect(bar(page).getByRole('button', { name: 'Fill' })).toBeVisible();
  });

  test('ZFL-16 AK1: with a copy moved and copied again should repeat the distance', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Repeat'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 200, 'Row');
    await page.keyboard.press(`${mod}+d`);
    await expect(objectOn(page, 'Ellipse: Row')).toHaveCount(2);
    await page.mouse.move(220, 220);
    await page.mouse.down();
    await page.mouse.move(400, 210, { steps: 5 });
    await page.mouse.up();

    await page.keyboard.press(`${mod}+d`);
    await expect(objectOn(page, 'Ellipse: Row')).toHaveCount(3);

    const places = await Promise.all(
      (await objectOn(page, 'Ellipse: Row').all()).map((one) => centerOf(one)),
    );
    const [first = 0, second = 0, third = 0] = places.map(({ x }) => x).sort((a, b) => a - b);
    expect(Math.abs(third - second - (second - first))).toBeLessThanOrEqual(1);
  });

  test('OBJ-04 AK9: with a click on a connection point should add the same shape there, in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Follow'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 200, 'First');

    // The point lies 20 pixels beside the shape, which is 180 wide.
    await page.mouse.click(200 + 90 + 20, 200);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Second');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Ellipse: Second')).toBeVisible();
    await expect(objectOn(page, /^Connector/)).toHaveCount(1);
    await page.keyboard.press(`${mod}+z`);
    await page.keyboard.press(`${mod}+z`);
    await expect(objectOn(page, /^(Connector|Ellipse: Second)/)).toHaveCount(0);
  });

  test('OBJ-04 AK9: with a second click on the same point should add a branch beside the first', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Branches'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 200, 'First');
    await page.mouse.click(200 + 90 + 20, 200);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Upper');
    await page.keyboard.press('Escape');
    await clickObject(page, 'Ellipse: First');
    const first = await centerOf(objectOn(page, 'Ellipse: First'));

    await page.mouse.click(first.x + 90 + 20, first.y);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Lower');
    await page.keyboard.press('Escape');

    const upper = await centerOf(objectOn(page, 'Ellipse: Upper'));
    const lower = await centerOf(objectOn(page, 'Ellipse: Lower'));
    expect(Math.abs(lower.x - upper.x)).toBeLessThanOrEqual(1);
    expect(lower.y - upper.y).toBeGreaterThan(120);
    await expect(objectOn(page, /^Connector/)).toHaveCount(2);
  });

  test('OBJ-04 AK14: with Ctrl or ⌘ and the arrows should build a flow without leaving the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Arrows'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 400, 200, 'First');
    const address = page.url();

    await page.keyboard.press(`${mod}+ArrowDown`);
    await expect(writingField(page)).toBeFocused();
    await expect(objectOn(page, /^Ellipse/)).toHaveCount(2);
    await page.keyboard.press(`${mod}+ArrowLeft`);
    await expect(objectOn(page, /^Ellipse/)).toHaveCount(3);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Last');
    await page.keyboard.press(`${mod}+ArrowLeft`);
    await page.keyboard.type('At ');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Ellipse: At Last')).toBeVisible();
    await expect(objectOn(page, /^Ellipse/)).toHaveCount(3);
    await expect(objectOn(page, /^Connector/)).toHaveCount(2);
    expect(page.url()).toBe(address);
  });

  test('OBJ-04 AK4: with a connector let go over nothing should offer what comes next', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Offer'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 200, 'First');
    const draw = async (x: number, y: number) => {
      await page.mouse.move(200 + 90 + 20, 200);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 5 });
      await page.mouse.up();
      await expect(page.getByRole('menu')).toBeVisible();
    };

    await draw(420, 420);
    await expect(page.getByRole('menuitem')).toHaveText(['Same shape', 'Diamond', 'Note', 'Text']);
    await page.getByRole('menuitem', { name: 'Diamond' }).click();
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Decide');
    await page.keyboard.press('Escape');
    await expect(objectOn(page, 'Diamond: Decide')).toBeVisible();

    await clickObject(page, 'Ellipse: First');
    await draw(330, 120);
    await page.keyboard.press('Escape');
    await expect(objectOn(page, /^Connector/)).toHaveCount(2);
  });

  test('OBJ-04 AK6: with two shapes selected should connect them with one click', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Connect'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 200, 'First');
    await placeEllipse(page, 200, 420, 'Second');
    await clickObject(page, 'Ellipse: First');
    await page.keyboard.down('Shift');
    await clickObject(page, 'Ellipse: Second');
    await page.keyboard.up('Shift');

    await bar(page).getByRole('button', { name: 'Connect' }).click();

    await expect(objectOn(page, /^Connector/)).toHaveCount(1);
  });

  test('OBJ-04 AK6: with "Connect to …" in the menu should connect an object without dragging', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Menu'));
    await writeNotes(page, 'One', 'Two');
    await clickObject(page, 'Note, Straw: One');
    await bar(page).getByRole('button', { name: 'More', exact: true }).click();

    await page.getByRole('menuitem', { name: 'Connect to …' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Connect', exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(objectOn(page, /^Connector/)).toHaveCount(1);
  });

  test('OBJ-04 AK14: with Ctrl or ⌘ and an arrow held should add only one object', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Held'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 300, 200, 'First');
    await page.keyboard.down(mod);

    // Every further press without letting go is a repetition for the page.
    for (let press = 0; press < 5; press += 1) await page.keyboard.down('ArrowDown');
    await page.keyboard.up('ArrowDown');
    await page.keyboard.up(mod);

    await expect(writingField(page)).toBeFocused();
    // What is written now lands behind everything the keys have added.
    await page.keyboard.type('Next');
    await page.keyboard.press('Escape');
    await expect(objectOn(page, 'Ellipse: Next')).toBeVisible();
    await expect(objectOn(page, /^Ellipse/)).toHaveCount(2);
    await expect(objectOn(page, /^Connector/)).toHaveCount(1);
  });

  test('OBJ-04 AK6: with the keyboard alone should connect two objects in the dialog', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Dialog'));
    await writeNotes(page, 'One', 'Two');
    await page.getByRole('button', { name: 'Connector', exact: true }).focus();

    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Connect', exact: true }).focus();
    await page.keyboard.press('Enter');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(objectOn(page, /^Connector/)).toHaveCount(1);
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

  test('UX 5.3: with another shape chosen for a clicked shape should go on writing at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Resume'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 300, 300, 'Go');
    await page.mouse.click(700, 100);
    await clickObject(page, 'Ellipse: Go');

    await bar(page).getByRole('button', { name: 'Change shape' }).click();
    await page.getByRole('button', { name: 'Hexagon' }).last().click();
    await page.keyboard.type(' on');

    await expect(objectOn(page, 'Hexagon: Go on')).toBeVisible();
  });

  test('UX 5.3: with a colour chosen in a panel that stays open should still go on writing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Colour'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 300, 300, 'Go');
    await page.mouse.click(700, 100);
    await clickObject(page, 'Ellipse: Go');

    await bar(page).getByRole('button', { name: 'Fill' }).click();
    await page.getByRole('group', { name: 'Fill' }).getByRole('button', { name: 'Mint' }).click();
    await page.keyboard.type(' on, now');

    await expect(objectOn(page, 'Ellipse: Go on, now')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('UX 5.3: with a colour chosen for a clicked note should go on writing at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Note colour'));
    await writeNotes(page, 'One');
    await page.mouse.click(200, 600);
    await clickObject(page, 'Note, Straw: One');

    await bar(page).getByRole('button', { name: 'Mint' }).click();
    await page.keyboard.type(' on');

    await expect(objectOn(page, 'Note, Mint: One on')).toBeVisible();
  });

  test('UX 5.3: with keys pressed faster than they are let go should keep all of them in order', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Fast'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 300, 300, 'Go');
    await page.mouse.click(700, 100);
    await clickObject(page, 'Ellipse: Go');

    await page.keyboard.down(' ');
    await page.keyboard.down('o');
    await page.keyboard.up(' ');
    await page.keyboard.up('o');
    await page.keyboard.type('n');

    await expect(objectOn(page, 'Ellipse: Go on')).toBeVisible();
  });

  test('UX 5.3: with the space bar held on a clicked shape should move the board and write nothing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Hand'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 300, 300, 'Go');
    await page.mouse.click(700, 100);
    await clickObject(page, 'Ellipse: Go');

    await page.keyboard.down(' ');
    await page.mouse.move(700, 500);
    await page.mouse.down();
    await page.mouse.move(800, 550, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up(' ');

    await expectAt(objectOn(page, 'Ellipse: Go'), 400, 350);
    await page.keyboard.type('!');
    await expect(objectOn(page, 'Ellipse: Go!')).toBeVisible();
  });

  test('OBJ-04 AK6, BAR-03 AK1: with "Connect" and a click on another shape should connect them', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Point'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 500, 'First');
    await placeEllipse(page, 200, 250, 'Second');

    await bar(page).getByRole('button', { name: 'Connect' }).click();
    await page.mouse.move(200, 400);
    await page.mouse.click(200, 500);

    await expect(objectOn(page, /^Connector/)).toHaveCount(1);
  });

  test('OBJ-04 AK5: with two shapes just connected should leave both visible below the bar', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Uncovered'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 300, 'First');
    await placeEllipse(page, 440, 300, 'Second');

    await page.keyboard.press('l');
    await page.mouse.move(200, 300);
    await page.mouse.down();
    await page.mouse.move(440, 300, { steps: 8 });
    await page.mouse.up();

    await expect(bar(page).getByRole('button', { name: 'Line', exact: true })).toBeVisible();
    const box = await bar(page).boundingBox();
    // Both shapes are 120 high, around the same line.
    expect(box && (box.y + box.height <= 240 || box.y >= 360)).toBe(true);
  });

  test('ZFL-10 AK7: with the connector dragged onto a shape should begin there and end with a click', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Line'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 500, 'First');
    await placeEllipse(page, 200, 250, 'Second');
    const tool = await centerOf(page.getByRole('button', { name: 'Connector', exact: true }));

    await page.mouse.move(tool.x, tool.y);
    await page.mouse.down();
    await page.mouse.move(200, 500, { steps: 8 });
    await page.mouse.up();
    await page.mouse.move(200, 400);
    await page.mouse.click(200, 250);

    await expect(objectOn(page, /^Connector/)).toHaveCount(1);
  });

  test('ZFL-16 AK1, OBJ-14 AK9: with Alt held while dragging should leave the original and lay down a copy', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Alt'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 200, 300, 'Copied');

    await page.keyboard.down('Alt');
    await page.mouse.move(200, 300);
    await page.mouse.down();
    await page.mouse.move(400, 480, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('Alt');

    await expect(objectOn(page, 'Ellipse: Copied')).toHaveCount(2);
  });

  test('ZFL-06 AK3: with numbers entered should change size and angle, each in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Numbers'));
    await writeNotes(page, 'One');
    await placeEllipse(page, 300, 300, 'Exact');
    await bar(page).getByRole('button', { name: 'More', exact: true }).click();
    await chooseWithin(page, 'Arrange', 'Size and position …');
    const width = page.getByRole('spinbutton', { name: 'Width' });
    await expect(width).toHaveValue('180');
    await expectAccessible(page);

    await width.fill('240');
    await width.press('Enter');
    await expect.poll(async () => (await sizeOf(objectOn(page, 'Ellipse: Exact'))).width).toBe(240);
    await page.getByRole('spinbutton', { name: 'Angle' }).fill('90');
    await page.getByRole('spinbutton', { name: 'Angle' }).press('Enter');
    await expect
      .poll(() => sizeOf(objectOn(page, 'Ellipse: Exact')))
      .toEqual({ width: 120, height: 240 });
    await page.keyboard.press('Escape');
    await page.keyboard.press(`${mod}+z`);

    await expect.poll(async () => (await sizeOf(objectOn(page, 'Ellipse: Exact'))).width).toBe(240);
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
});

import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  clickObject,
  expectAt,
  objectOn,
  openBoardPage,
  showBoard,
  showUnitsAsPixels,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { objectsIn } from '../answers.ts';
import { chooseColor } from '../support/colors.ts';

/** Unlike the defaults of a new account. */
const text = { fontSize: 40, color: 'brick' };
const shape = {
  variant: 'ellipse',
  fill: 'sky',
  stroke: 'blue',
  strokeWidth: 4,
  strokeStyle: 'dashed',
  opacity: 0.5,
  align: 'start',
};
const note = { format: 'wide', scale: 1, color: 'mint' };

/** Drags a tool out of the toolbar and lets go beside the note that is already there. */
async function dragOut(page: Page, tool: string): Promise<void> {
  const from = await centerOf(page.getByRole('button', { name: tool, exact: true }));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(300, 300, { steps: 8 });
  await page.mouse.up();
}

/** What the server has saved of all objects of a kind. */
async function propsOf(page: Page, board: string, wanted: string): Promise<object[]> {
  const response = await page.request.get(`/api/boards/${board}/document`);
  const objects = await objectsIn(response);
  return objects.filter(({ kind }) => kind === wanted).map(({ props }) => props);
}

if (needsServer) {
  for (const { tool, created } of [
    { tool: 'Text', created: 'Text: Dropped' },
    { tool: 'Shape', created: 'Rectangle: Dropped' },
  ]) {
    test(`ZFL-10 AK1: with the tool ${tool} dragged onto the board should take text there at once`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolDefaults: { shape: { ...shape, variant: 'rectangle' } } });
      await showBoard(page, await createBoard(mira, baseURL, 'Dragged'));
      await writeNotes(page, 'One');

      await dragOut(page, tool);
      await expect(writingField(page)).toBeFocused();
      await page.keyboard.type('Dropped');
      await page.keyboard.press('Escape');

      const object = objectOn(page, created);
      await expect(object).toBeVisible();
      const box = await object.boundingBox();
      expect(box?.x).toBeLessThanOrEqual(300);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeGreaterThanOrEqual(300);
      expect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) / 2 - 300)).toBeLessThan(30);
      await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    });
  }

  test('ZFL-10 AK6: with other choices used last should show and name them on the tools', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { toolDefaults: { note, text, shape } });

    await showBoard(page, await createBoard(mira, baseURL, 'Choices'));

    const tool = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(tool('Note')).toHaveAccessibleDescription('Mint, Wide');
    await expect(tool('Text')).toHaveAccessibleDescription('Brick');
    await expect(tool('Shape')).toHaveAccessibleDescription('Ellipse, Sky');
  });

  for (const { name, create } of [
    {
      name: 'a click',
      create: async (page: Page) => {
        await page.keyboard.press('s');
        await page.mouse.click(300, 300);
      },
    },
    { name: 'a drag', create: (page: Page) => dragOut(page, 'Shape') },
    {
      name: 'the key O and a click',
      create: async (page: Page) => {
        await page.keyboard.press('o');
        await page.mouse.click(300, 300);
      },
    },
  ]) {
    test(`ZFL-10 AK6: with ${name} should create a shape with the last choices`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolDefaults: { shape } });
      const board = await createBoard(mira, baseURL, 'Choices');
      await showBoard(page, board);
      await writeNotes(page, 'One');

      await create(page);
      await expect(writingField(page)).toBeFocused();
      await page.keyboard.type('Same');
      await page.keyboard.press('Escape');

      await expect(objectOn(page, 'Ellipse: Same')).toBeVisible();
      await expect
        .poll(async () => {
          const response = await mira.request.get(`/api/boards/${board}/preview`);
          const objects = await objectsIn(response);
          return objects.find(({ kind }) => kind === 'shape')?.props;
        })
        .toMatchObject(shape);
    });
  }

  test('ZFL-10 AK3: with Escape during a drag from the toolbar should leave nothing, also to undo', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Cancelled'));
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');
    const all = page.getByRole('application').getByRole('group');
    const from = await centerOf(page.getByRole('button', { name: 'Note', exact: true }));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(300, 300, { steps: 8 });

    await page.keyboard.press('Escape');
    await page.mouse.up();

    await expect(writingField(page)).toHaveCount(0);
    await expect(all).toHaveCount(1);
    // The last step is still the note from before.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(objectOn(page, 'Note, Straw: One')).toHaveCount(0);
  });

  test('ZFL-10 AK7: with the pen dragged out of the toolbar should only choose it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Pens'));
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');
    const pen = page.getByRole('button', { name: 'Pen', exact: true }).last();

    await dragOut(page, 'Pen');

    await expect(pen).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('application').getByRole('group')).toHaveCount(1);
  });

  test('ZFL-10 AK7: with marker and eraser dragged onto the board should only choose them', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page);
    await showBoard(page, await createBoard(mira, baseURL, 'Pens'));
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');
    await page.keyboard.press('p');

    for (const name of ['Marker', 'Eraser']) {
      await dragOut(page, name);

      await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }

    await expect(page.getByRole('application').getByRole('group')).toHaveCount(1);
  });

  test('ZFL-10 AK6: with a text created by click, drag and key should use the last choices each time', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { toolDefaults: { text } });
    const board = await createBoard(mira, baseURL, 'Texts');
    await showBoard(page, board);
    await writeNotes(page, 'One');
    const ways = [
      async () => {
        await page.keyboard.press('t');
        await page.mouse.click(200, 150);
      },
      () => dragOut(page, 'Text'),
      () => page.getByRole('button', { name: 'Text', exact: true }).press('Enter'),
    ];

    for (const [index, create] of ways.entries()) {
      await create();
      await expect(writingField(page)).toBeFocused();
      await page.keyboard.type(`Way ${String(index)}`);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }

    await expect.poll(() => propsOf(page, board, 'text')).toMatchObject([text, text, text]);
  });

  test('ZFL-10 AK6: with another colour chosen for note and text should keep it for the next one', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page);
    const board = await createBoard(mira, baseURL, 'Kept');
    await showBoard(page, board);
    await writeNotes(page, 'One');
    await page.keyboard.press('Escape');
    const choose = async (tool: string, color: string) => {
      await page.getByRole('button', { name: tool, exact: true }).click();
      const options = new RegExp(`^Options for the next ${tool}`, 'i');
      await chooseColor(page.getByRole('toolbar', { name: options }), color);
      await page.keyboard.press('Escape');
    };
    await choose('Note', 'Mint');
    await choose('Text', 'Brick');

    await page.getByRole('button', { name: 'Note', exact: true }).press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Two');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Text', exact: true }).press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Three');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Mint: Two')).toBeVisible();
    await expect.poll(() => propsOf(page, board, 'text')).toMatchObject([{ color: 'brick' }]);
  });

  test('BAR-03 AK1: with S, M or L clicked should resize the note around its middle', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Size'));
    await writeNotes(page, 'One');
    await showUnitsAsPixels(page);
    await clickObject(page, 'Note, Straw: One');
    const object = objectOn(page, 'Note, Straw: One');
    const { x, y } = await centerOf(object);

    await page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Large', exact: true })
      .click();

    await expect.poll(async () => (await object.boundingBox())?.width).toBeCloseTo(280, 0);
    await expectAt(object, x, y);
  });
}

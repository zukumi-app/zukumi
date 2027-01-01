import { expect, type Locator, type Page } from '@playwright/test';
import {
  clickObject,
  leaveFirstNote,
  objectOn,
  openBoardPage,
  settledCenterOf,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { insertObjects } from '../support/export.ts';
import { mod } from '../support/shapes.ts';

/** With these sizes the middle of the upper edge comes out a hair above the shape. */
const shapes = [
  { variant: 'ellipse', name: 'Ellipse', width: 126, height: 83 },
  { variant: 'diamond', name: 'Diamond', width: 120.1, height: 123.1 },
  { variant: 'star', name: 'Star', width: 120, height: 119 },
  { variant: 'cylinder', name: 'Cylinder', width: 184, height: 121 },
] as const;

type Shape = (typeof shapes)[number];

const shapeWith = ({ variant, width, height }: Shape, text: string, x: number, order: string) => ({
  id: crypto.randomUUID(),
  kind: 'shape',
  props: {
    ...{ x, y: 0, order, variant, width, height },
    ...{ fill: 'white', stroke: 'ink', strokeWidth: 2, strokeStyle: 'solid' },
    ...{ opacity: 1, align: 'center' },
  },
  texts: {
    text: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
  },
});

async function upperEdgeOf(shape: Locator): Promise<{ x: number; y: number }> {
  const { x } = await settledCenterOf(shape);
  const box = await shape.boundingBox();
  if (box === null) throw new Error('The shape is not visible');
  return { x, y: box.y };
}

const connectors = (page: Page): Locator => objectOn(page, /^Connector/);

for (const shape of shapes) {
  const { variant, name } = shape;

  test(`OBJ-04 AK6, AK14: with the upper edge of a ${variant} should keep connectors dragged and made by key`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, `Edge of a ${variant}`);
    const page = await openBoardPage(mira, board);
    await leaveFirstNote(page);
    await insertObjects(page, [
      shapeWith(shape, 'A', 0, 'V00000'),
      shapeWith(shape, 'B', 400, 'V00001'),
    ]);
    await page.keyboard.press('Escape');
    const from = await settledCenterOf(objectOn(page, `${name}: A`));
    const edge = await upperEdgeOf(objectOn(page, `${name}: B`));

    await page.keyboard.press('l');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(edge.x, edge.y - 1, { steps: 8 });
    await page.mouse.up();
    await expect(connectors(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await clickObject(page, `${name}: A`);
    await page.keyboard.press(`${mod}+ArrowDown`);
    await expect(page.getByRole('textbox', { name })).toBeFocused();
    await page.keyboard.type('C');
    await page.keyboard.press('Escape');

    await expect(page.getByRole('banner').getByText('Saved', { exact: true })).toBeVisible();
    // Another page only shows what the server has taken.
    const again = await openBoardPage(mira, board);
    await expect(objectOn(again, `${name}: C`)).toHaveCount(1);
    await expect(connectors(again)).toHaveCount(2);
    await expect(connectors(page)).toHaveCount(2);
  });
}

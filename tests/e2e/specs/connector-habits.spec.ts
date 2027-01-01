import { expect, type Page } from '@playwright/test';
import { objectOn, openWithUsualTools, settledCenterOf, writingField } from '../board-page.ts';
import { objectsIn, propsIn } from '../answers.ts';
import { darknessIn } from '../pixels.ts';
import { createBoard, test } from '../real-server.ts';
import { bar, connectEllipses, connector } from '../support/connectors.ts';

interface Habits {
  avoidsObjects: boolean;
  jumpsLines: boolean;
}

/** As the server has saved them for every connector. */
async function habitsOn(page: Page, board: string): Promise<readonly Habits[]> {
  const objects = await objectsIn(await page.request.get(`/api/boards/${board}/document`));
  const lines = propsIn<Habits>(objects, 'connector', ['avoidsObjects', 'jumpsLines']);
  return lines.map(({ avoidsObjects, jumpsLines }) => ({ avoidsObjects, jumpsLines }));
}

test('OBJ-04: with the switches of a connector used should keep each choice and show it again', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Habits');
  const page = await openWithUsualTools(mira, board, 'advanced');
  await connectEllipses(page);
  const around = page.getByRole('switch', { name: 'Go around objects' });
  const over = page.getByRole('switch', { name: 'Jump over other lines' });
  await bar(page).getByRole('button', { name: 'Line', exact: true }).click();
  await expect(around).toBeChecked();
  await expect(over).toBeChecked();

  await around.click();
  await expect
    .poll(() => habitsOn(page, board))
    .toEqual([{ avoidsObjects: false, jumpsLines: true }]);
  await over.click();
  await expect
    .poll(() => habitsOn(page, board))
    .toEqual([{ avoidsObjects: false, jumpsLines: false }]);

  await expect(around).not.toBeChecked();
  await expect(over).not.toBeChecked();
  await page.getByRole('button', { name: 'Straight', exact: true }).click();
  await expect(around).toBeDisabled();
  await expect(over).toBeEnabled();
});

test('OBJ-04 AK7: with an object deleted should say that its connector went along, and bring both back in one step', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Deleted along'));
  await connectEllipses(page);
  await page.keyboard.press('Escape');
  await page.mouse.click(200, 300);

  await page.keyboard.press('Delete');

  await expect(objectOn(page, 'Ellipse: First')).toHaveCount(0);
  await expect(connector(page)).toHaveCount(0);
  await expect(page.getByText('1 object deleted. Connectors deleted with it: 1.')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(objectOn(page, 'Ellipse: First')).toBeVisible();
  await expect(connector(page)).toHaveCount(1);
});

const waysOut = [
  { name: 'Escape', leave: (page: Page) => page.keyboard.press('Escape') },
  { name: 'a click beside it', leave: (page: Page) => page.mouse.click(320, 520) },
  { name: 'Tab', leave: (page: Page) => page.keyboard.press('Tab') },
  {
    name: 'another tool',
    leave: (page: Page) =>
      page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Pen' }).click(),
  },
];
for (const { name, leave } of waysOut) {
  test(`OBJ-04: with a text marked and left unchanged with ${name} should still show it`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Unchanged'));
    await connectEllipses(page);
    await page.mouse.dblclick(320, 300);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Yes');
    await page.keyboard.press('Escape');
    await expect(objectOn(page, 'Connector: Yes')).toBeVisible();
    await page.mouse.dblclick(320, 300);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    // Only a line already drawn without its text has to be drawn anew.
    await settledCenterOf(connector(page));

    await leave(page);

    // Neither the words in the field nor the marks of a selection may count.
    await expect(writingField(page)).toHaveCount(0);
    await expect(async () => {
      // With another tool, the first one only leads back to selecting.
      await page.keyboard.press('Escape');
      await expect(bar(page)).toHaveCount(0, { timeout: 500 });
    }).toPass();
    // The line leaves a gap here, whether its text is drawn or not.
    const gap = { x: 314, y: 295, width: 12, height: 10 };
    await expect.poll(() => darknessIn(page, gap)).toBeGreaterThan(100);
  });
}

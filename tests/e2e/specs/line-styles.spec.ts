import { expect, type Page } from '@playwright/test';
import { drawFrame, leaveFirstNote, objectOn, showBoard } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { insertObjects } from '../support/export.ts';
import { bar, placeEllipse } from '../support/shapes.ts';

const usual = ['Solid', 'Dashed', 'Dotted'];
const rare = ['Dash-dot', 'Zigzag', 'Double'];
const usualEdges = ['Solid', 'Dashed', 'None'];

/** What a row of buttons in the open panel offers. */
const offered = (page: Page, group: string): Promise<string[]> =>
  page
    .getByRole('group', { name: group, exact: true })
    .getByRole('button')
    .evaluateAll((all) => all.map((each) => each.getAttribute('aria-label') ?? ''));

async function openPanel(page: Page, button: string, group: string): Promise<void> {
  await bar(page).getByRole('button', { name: button }).click();
  await expect(page.getByRole('group', { name: group, exact: true })).toBeVisible();
}

for (const { level, styles, edges } of [
  { level: 'advanced', styles: usual, edges: usualEdges },
  {
    level: 'expert',
    styles: [...usual, ...rare],
    edges: ['Solid', 'Dashed', 'Dash-dot', 'Zigzag', 'Double', 'Wavy', 'Torn', 'None'],
  },
]) {
  test(`OBJ-03 AK1, OBJ-05: with the level ${level} should offer the lines that belong to it`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { level });
    await showBoard(page, await createBoard(mira, baseURL, 'Lines'));
    await leaveFirstNote(page);
    await placeEllipse(page, 400, 300, 'Oven');

    await openPanel(page, 'Outline', 'Line style');
    expect(await offered(page, 'Line style')).toEqual(styles);
    await page.keyboard.press('Escape');
    await drawFrame(page, { x: 700, y: 250, title: 'Kitchen' });
    await openPanel(page, 'Corners and edge', 'Edge');

    expect(await offered(page, 'Edge')).toEqual(edges);
  });
}

test('OBJ-03 AK1: with a double line there already should show it on a lower level and let people leave it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await mira.newPage();
  await ownPreferences(page, { level: 'advanced' });
  await showBoard(page, await createBoard(mira, baseURL, 'Lines'));
  await leaveFirstNote(page);
  const look = { fill: 'white', stroke: 'ink', strokeWidth: 2, strokeStyle: 'double' };
  await insertObjects(page, [
    {
      id: crypto.randomUUID(),
      kind: 'shape',
      props: {
        ...{ x: 0, y: 0, order: 'V00000', variant: 'ellipse', width: 200, height: 120 },
        ...{ ...look, opacity: 1, align: 'center' },
      },
      texts: { text: { type: 'doc', content: [{ type: 'paragraph' }] } },
    },
  ]);
  await expect(objectOn(page, /^Ellipse/)).toBeAttached();
  const styles = page.getByRole('group', { name: 'Line style', exact: true });

  await openPanel(page, 'Outline', 'Line style');
  await expect(styles.getByRole('button', { name: 'Double' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await offered(page, 'Line style')).toEqual([...usual, 'Double']);
  await styles.getByRole('button', { name: 'Solid' }).click();

  await expect.poll(() => offered(page, 'Line style')).toEqual(usual);
});

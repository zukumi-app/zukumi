import { expect, type Locator, type Page } from '@playwright/test';
import { objectOn, openBoardPage, settledCenterOf, showUnitsAsPixels } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const table = (page: Page): Locator => objectOn(page, /^Table/);
const place = (page: Page): Locator => bar(page).getByRole('status');

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function boxOf(page: Page): Promise<Box> {
  await settledCenterOf(table(page));
  const box = await table(page).boundingBox();
  if (box === null) throw new Error('The table is not visible');
  return box;
}

const sizeOf = async (page: Page): Promise<[number, number]> => {
  const box = await table(page).boundingBox();
  return [Math.round(box?.width ?? 0), Math.round(box?.height ?? 0)];
};

type SignIn = (
  person: DemoKey,
) => ReturnType<Page['context']> | Promise<ReturnType<Page['context']>>;

/** A board with a new table and texts in its first cells. */
async function open(signIn: SignIn, baseURL: string | undefined, ...texts: string[]) {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Table'));
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^Table/ })).toBeFocused();
  for (const text of texts) {
    await page.keyboard.type(text);
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Escape');
  await expect(bar(page)).toBeVisible();
  return page;
}

async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();
}

test('OBJ-08 AK5: with a table nobody has selected should drag its line at once and show so before', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Name');
  // Widths are whole units, so only there does a pixel dragged count as one.
  await showUnitsAsPixels(page);
  const { x, y, width, height } = await boxOf(page);
  await page.keyboard.press('Escape');
  await expect(bar(page)).toBeHidden();

  await page.mouse.move(x + width / 3, y + height / 2);
  const cursor = (): Promise<string> =>
    page.evaluate(
      ([left, top]) => {
        const below = document.elementFromPoint(left, top);
        return below === null ? '' : getComputedStyle(below).cursor;
      },
      [x + width / 3, y + height / 2] as const,
    );
  await expect.poll(cursor).toBe('ew-resize');
  await drag(page, [x + width / 3, y + height / 2], [x + width / 3 + 60, y + height / 2]);

  await expect.poll(() => sizeOf(page)).toEqual([Math.round(width) + 60, Math.round(height)]);
  expect(Math.round((await boxOf(page)).x)).toBe(Math.round(x));
});

test('OBJ-08 AK5: with a corner dragged should change the whole table and take it back in one step', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Name');
  const { x, y, width, height } = await boxOf(page);

  await drag(page, [x + width, y + height], [x + width + 90, y + height + 60]);
  await expect.poll(async () => (await sizeOf(page))[0]).toBeGreaterThan(Math.round(width) + 80);
  await page.getByRole('button', { name: 'Undo' }).click();

  await expect.poll(() => sizeOf(page)).toEqual([Math.round(width), Math.round(height)]);
});

test('OBJ-08 AK5: with a row growing while somebody writes should shrink again with the text', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL);
  const [, before] = await sizeOf(page);
  const { x, y, width, height } = await boxOf(page);
  await page.mouse.dblclick(x + width / 2, y + height / 2);
  await expect(page.getByRole('textbox', { name: /^Table/ })).toBeFocused();

  await page.keyboard.type('Wood and glue and screws and paint and brushes');
  await expect.poll(async () => (await sizeOf(page))[1]).toBeGreaterThan(before + 20);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');

  await expect.poll(async () => (await sizeOf(page))[1]).toBe(before);
});

test('OBJ-08 AK5: with the grip of a row clicked should delete only that row with the key', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Name');
  const { x, y, width, height } = await boxOf(page);

  await page.mouse.click(x, y + height / 2);
  await expect(place(page)).toContainText('Row 2 of 3');
  await page.keyboard.press('Delete');

  await expect(place(page)).toContainText('Row 2 of 2');
  const rowHeight = height / 3;
  await expect.poll(async () => (await sizeOf(page))[1]).toBe(Math.round(height - rowHeight));
  expect((await sizeOf(page))[0]).toBe(Math.round(width));
});

test('OBJ-08 AK5: with the keyboard only should choose, insert, move, size and delete a column', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Name', 'Day', 'Place');
  const press = async (name: string): Promise<void> => {
    await bar(page).getByRole('button', { name, exact: true }).focus();
    await page.keyboard.press('Enter');
  };

  await press('Choose a column');
  await expect(place(page)).toContainText('Column 1 of 3 Name');
  await expect(
    bar(page).getByRole('button', { name: 'Column on the right', exact: true }),
  ).toBeFocused();
  await press('Insert a column on the right');
  await expect(place(page)).toContainText('Column 2 of 4');
  await press('Delete column');
  await expect(place(page)).toContainText('Column 2 of 3 Day');
  await press('Width and place');
  await expectAccessible(page, true);
  await page.getByRole('button', { name: 'Move left' }).click();
  await expect(place(page)).toContainText('Column 1 of 3 Day');
  const [before] = await sizeOf(page);
  const width = page.getByRole('spinbutton', { name: 'Width' });
  const chosen = Number(await width.inputValue());
  await width.fill(String(chosen * 2));
  await width.press('Enter');

  await expect.poll(async () => (await sizeOf(page))[0]).toBeGreaterThan(before);
  await page.keyboard.press('Escape');
  await press('Back to the whole table');
  await expect(bar(page).getByRole('button', { name: 'Choose a row' })).toBeFocused();
});

test('OBJ-08 AK5, Q-08: with the buttons for a column slow to load should still give them the focus', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Name');
  const { promise: isWanted, resolve: letThemCome } = Promise.withResolvers<undefined>();
  const held: string[] = [];
  await page.context().route('**/_nuxt/*.js', async (route) => {
    held.push(route.request().url());
    await isWanted;
    await route.continue();
  });
  await bar(page).getByRole('button', { name: 'Choose a column' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => held).not.toEqual([]);
  // Nothing but its padding is left of the bar.
  await expect.poll(async () => (await bar(page).boundingBox())?.height).toBeLessThan(24);

  letThemCome(undefined);

  await expect(
    bar(page).getByRole('button', { name: 'Column on the right', exact: true }),
  ).toBeFocused();
  await expect(bar(page)).toHaveCSS('opacity', '1');
});

test('OBJ-08 AK5: with another font size and alignment should change all cells', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Name');
  const [, before] = await sizeOf(page);

  await bar(page).getByRole('button', { name: 'Text size: 26' }).click();
  await page.getByRole('button', { name: '64', exact: true }).click();

  await expect.poll(async () => (await sizeOf(page))[1]).toBeGreaterThan(before);
  await expect(bar(page).getByRole('button', { name: 'Text size: 64' })).toBeVisible();
});

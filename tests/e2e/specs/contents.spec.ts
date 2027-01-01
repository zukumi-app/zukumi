import { expect, type Page } from '@playwright/test';
import { objectOn } from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { test } from '../real-server.ts';
import { bar, insert, open } from '../support/contents.ts';
import { boxOf } from '../support/layout.ts';
import { openColors } from '../support/colors.ts';

/** Goes to a row of the selected table with the bar, which says how it begins. */
async function expectRow(page: Page, number: number, text: string): Promise<void> {
  await bar(page).getByRole('button', { name: 'Choose a row' }).click();
  for (let at = 1; at < number; at += 1) {
    await bar(page).getByRole('button', { name: 'Row below', exact: true }).click();
    await expect(bar(page).getByRole('status')).toContainText(`Row ${String(at + 1)} of `);
  }
  await expect(bar(page).getByRole('status')).toContainText(text);
}

test('OBJ-12 AK1: with a sticker searched for should put it on the board', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Stickers');
  await insert(page, 'Sticker');
  await expect(page.getByRole('searchbox', { name: 'Search' })).toBeFocused();
  await page.keyboard.type('rock');
  await expectAccessible(page);

  await page.keyboard.press('Enter');

  // The panel stays open and has the same name without a colon.
  await expect(objectOn(page, /^Sticker:/)).toBeVisible();
});

test('OBJ-12 AK2, ZFL-11 AK2: with an address in the search should become a link card nobody loads', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Links');
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.getByRole('button', { name: 'Insert more' }).click();

  await page.keyboard.type('https://example.com/plan');
  await page.getByRole('button', { name: 'Link card to example.com' }).click();

  await expect(objectOn(page, /^Link card/)).toBeVisible();
  const link = bar(page).getByRole('link', { name: 'Open link' });
  await expect(link).toHaveAttribute('href', 'https://example.com/plan');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(requests.filter((url) => url.includes('example.com'))).toEqual([]);
});

test('OBJ-12 AK2: with a link card chosen should ask for the address and explain a wrong one', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Address');
  await insert(page, 'Link card');
  const address = page.getByRole('textbox', { name: 'Address' });
  await expect(address).toBeFocused();
  await page.keyboard.type('garden');
  await page.keyboard.press('Enter');
  await expect(page.getByText('This is not a web or e-mail address.')).toBeVisible();
  await expect(address).toBeFocused();
  await expectAccessible(page);

  await address.fill('example.com/plan');
  await page.getByRole('button', { name: 'Insert', exact: true }).click();

  await expect(objectOn(page, /^Link card:/)).toBeVisible();
  await expect(bar(page).getByRole('link', { name: 'Open link' })).toHaveAttribute(
    'href',
    'https://example.com/plan',
  );
});

for (const width of [1440, 390, 320]) {
  test(`OBJ-12 AK1: with ${String(width)} pixels should give every sticker room`, async ({
    signIn,
    baseURL,
  }) => {
    const page = await open(signIn, baseURL, 'Room for stickers');
    await page.setViewportSize({ width, height: 800 });
    await insert(page, 'Sticker');
    const stickers = page.getByRole('group', { name: 'Stickers' }).getByRole('button');
    await expect(stickers.first()).toBeVisible();

    const [first, second, below] = await Promise.all([
      boxOf(stickers.nth(0)),
      boxOf(stickers.nth(1)),
      boxOf(stickers.nth(6)),
    ]);

    expect(first.width).toBeGreaterThanOrEqual(40);
    expect(first.height).toBeGreaterThanOrEqual(40);
    expect(second.x).toBeGreaterThan(first.x + first.width);
    expect(below.x).toBeCloseTo(first.x, 0);
    expect(await overflow(page)).toBe(0);
  });
}

test('OBJ-08 AK2: with Tab should go through the cells and add a row behind the last one', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Table');
  await insert(page, 'Table');
  await expect(page.getByRole('textbox', { name: /^Table/ })).toBeFocused();

  for (let cell = 1; cell <= 10; cell += 1) {
    await page.keyboard.type(`Cell ${String(cell)}`);
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Escape');

  await expectRow(page, 4, 'Cell 10');
});

test('OBJ-08 AK4: with a click below the table should start writing in the first cell of the last row', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Add a row');
  await insert(page, 'Table');
  const field = page.getByRole('textbox', { name: /^Table/ });
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Add row', exact: true }).click();

  await expect(field).toBeFocused();
  await page.keyboard.type('Last');
  await page.keyboard.press('Escape');
  await expectRow(page, 4, 'Last');
});

test('OBJ-08 AK1: with a row chosen in the bar should order and delete them without dragging', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Rows');
  await insert(page, 'Table');
  await expect(page.getByRole('textbox', { name: /^Table/ })).toBeFocused();
  await page.keyboard.type('First');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('Second');
  await page.keyboard.press('Escape');
  const place = bar(page).getByRole('status');
  await bar(page).getByRole('button', { name: 'Choose a row' }).click();
  await expect(place).toContainText('Row 1 of 3 First');
  await expectAccessible(page, true);

  await bar(page).getByRole('button', { name: 'Height and place' }).click();
  await page.getByRole('button', { name: 'Move down' }).click();
  await expect(place).toContainText('Row 2 of 3 First');
  await page.keyboard.press('Escape');
  await bar(page).getByRole('button', { name: 'Row above', exact: true }).click();
  await expect(place).toContainText('Row 1 of 3 Second');
  await bar(page).getByRole('button', { name: 'Delete row' }).click();

  await expect(place).toContainText('Row 1 of 2 First');
});

test('OBJ-09 AK1: with a card written should mark it as done from the bar', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Card');
  await insert(page, 'Card');
  await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
  await page.keyboard.type('Buy seeds');
  await page.keyboard.press('Escape');
  await expect(objectOn(page, /^Card, White: Buy seeds/)).toBeVisible();
  const done = bar(page).getByRole('button', { name: 'Done' });

  await done.click();

  await expect(done).toHaveAttribute('aria-pressed', 'true');
  await expectAccessible(page);
});

test('OBJ-06 AK1, AK4: with the pen should draw, and with the eraser take it away again', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Pen');
  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  const stroke = objectOn(page, /^Stroke/);

  await page.mouse.move(200, 200);
  await page.mouse.down();
  await page.mouse.move(400, 220, { steps: 8 });
  await page.mouse.up();
  await expect(stroke).toHaveCount(1);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Eraser' }).click();
  await page.mouse.move(300, 150);
  await page.mouse.down();
  await page.mouse.move(300, 280, { steps: 8 });
  await page.mouse.up();

  await expect(stroke).toHaveCount(0);
});

test('OBJ-06 AK4: with only parts wanted should leave both ends of a line', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Parts');
  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  await page.mouse.move(200, 200);
  await page.mouse.down();
  await page.mouse.move(400, 200, { steps: 8 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Eraser' }).click();
  await page.getByRole('button', { name: 'Only parts' }).click();

  await page.mouse.move(300, 150);
  await page.mouse.down();
  await page.mouse.move(300, 280, { steps: 8 });
  await page.mouse.up();

  await expect(objectOn(page, /^Stroke/)).toHaveCount(2);
});

test('OBJ-06 AK1: with the marker chosen by key should draw and offer its own colours', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Marker');
  await page.keyboard.press('Shift+P');
  const options = page.getByRole('toolbar', { name: /Marker/ });
  await expect(options.getByRole('button', { name: 'Marker' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect((await openColors(options)).getByRole('button', { name: 'Yellow' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.mouse.move(200, 200);
  await page.mouse.down();
  await page.mouse.move(400, 220, { steps: 8 });
  await page.mouse.up();

  await expect(objectOn(page, /^Stroke/)).toHaveCount(1);
});

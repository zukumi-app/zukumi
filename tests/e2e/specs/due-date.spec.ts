import { expect, type Locator, type Page } from '@playwright/test';
import { objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const field = (page: Page): Locator =>
  page.getByRole('dialog').getByLabel('Due date', { exact: true });
const choice = (page: Page, name: string): Locator =>
  page.getByRole('button', { name, exact: true });

/** A board with a card whose details are open, on a day that is known. */
async function openDetails(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await choice(page, 'Card').click();
  await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
  await page.keyboard.type('Paint the wall');
  await page.keyboard.press('Escape');
  await expect(objectOn(page, /^Card/)).toBeVisible();
  await choice(page, 'Due date').click();
  await expect(field(page)).toBeVisible();
}

test('OBJ-09 AK1: with a quick choice should set the date and take it away again', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Due soon'));
  await writeNotes(page, 'One');
  await openDetails(page);

  await choice(page, 'Tomorrow').click();

  const tomorrow = await page.evaluate(() => {
    const day = new Date();
    day.setDate(day.getDate() + 1);
    const pad = (part: number): string => String(part).padStart(2, '0');
    return [String(day.getFullYear()), pad(day.getMonth() + 1), pad(day.getDate())].join('-');
  });
  await expect(field(page)).toHaveValue(tomorrow);
  await expect(choice(page, 'Tomorrow')).toHaveAttribute('aria-pressed', 'true');
  await choice(page, 'No date').click();
  await expect(field(page)).toHaveValue('');
});

test('OBJ-09 AK1: with the details open since yesterday should count from today', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Past midnight'));
  await writeNotes(page, 'One');
  await openDetails(page);
  const [year, month, day] = await page.evaluate(() => {
    const now = new Date();
    return [now.getFullYear(), now.getMonth(), now.getDate()] as const;
  });
  const nextDay = new Date(Date.UTC(year, month, day + 1, 12));
  await page.clock.setFixedTime(nextDay);

  await choice(page, 'Today').click();

  await expect(field(page)).toHaveValue(nextDay.toISOString().slice(0, 10));
});

test('OBJ-09 AK1: with a date typed should keep the finished one only, as one step to undo', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Typed'));
  await writeNotes(page, 'One');
  await openDetails(page);
  const year = await page.evaluate(() => new Date().getFullYear() + 1);
  await field(page).focus();

  await page.keyboard.type(`1212${String(year)}`);
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveCount(0);
  await choice(page, 'Due date').click();
  await expect(field(page)).toHaveValue(`${String(year)}-12-12`);
  await page.keyboard.press('Escape');
  await objectOn(page, /^Card/).focus();
  await page.keyboard.press(`${mod}+z`);
  await choice(page, 'Due date').click();

  await expect(field(page)).toHaveValue('');
});

test('OBJ-09 AK1: with a year far away typed should say which ones there are and keep the date', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Far away'));
  await writeNotes(page, 'One');
  await openDetails(page);
  await field(page).focus();

  await page.keyboard.type('12121999');
  await page.keyboard.press('Enter');

  await expect(page.getByText(/^Choose a date between \d{4} and \d{4}\.$/)).toBeVisible();
  await choice(page, 'Today').click();
  await expect(page.getByText(/^Choose a date between/)).toHaveCount(0);
});

const ways: readonly (readonly [string, (page: Page) => Promise<void>])[] = [
  ['Escape', (page) => page.keyboard.press('Escape')],
  ['a click on the board', (page) => page.mouse.click(60, 400)],
];
for (const [way, leave] of ways) {
  test(`OBJ-09 AK1: with a year far away typed and ${way} should still say which ones there are`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Left early'));
    await writeNotes(page, 'One');
    await openDetails(page);
    await field(page).focus();
    await page.keyboard.type('12121999');

    await leave(page);

    await expect(field(page)).toHaveCount(0);
    await expect(page.getByText(/^Choose a date between \d{4} and \d{4}\.$/)).toBeVisible();
  });
}

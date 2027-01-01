import { expect, type Locator, type Page } from '@playwright/test';
import { fixChance, objectOn, openBoardPage, settledCenterOf, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';
import { chooseColor } from '../support/colors.ts';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const stack = (page: Page): Locator => objectOn(page, /^Stack of/);

type SignIn = (
  person: DemoKey,
) => ReturnType<Page['context']> | Promise<ReturnType<Page['context']>>;

/** Three notes on top of each other, the last one highest and in a colour of its own on request. */
async function openStack(
  signIn: SignIn,
  baseURL: string | undefined,
  color?: string,
): Promise<Page> {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Stack'));
  await writeNotes(page, 'Bread', 'Milk', 'Salt');
  if (color !== undefined) {
    await chooseColor(bar(page), color);
    await page.keyboard.press('Escape');
  }
  await page.keyboard.press(`${mod}+a`);
  await bar(page).getByRole('button', { name: 'Arrange' }).click();
  await page.getByRole('button', { name: 'Stack notes' }).click();
  await expect(objectOn(page, 'Stack of 3 notes, on top: Salt')).toBeVisible();
  return page;
}

test('NOT-10 AK1: with notes stacked should show one object, and undo brings all of them back', async ({
  signIn,
  baseURL,
}) => {
  const page = await openStack(signIn, baseURL);
  await expect(objectOn(page, /^Note, Straw/)).toHaveCount(0);
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Undo' }).click();

  await expect(objectOn(page, /^Note, Straw/)).toHaveCount(3);
  await expect(stack(page)).toHaveCount(0);
});

test('NOT-10 AK2: with the next note asked for should show the one below', async ({
  signIn,
  baseURL,
}) => {
  const page = await openStack(signIn, baseURL);

  await bar(page).getByRole('button', { name: 'Next note' }).click();
  await expect(objectOn(page, 'Stack of 3 notes, on top: Milk')).toBeVisible();
  await bar(page).getByRole('button', { name: 'Previous note' }).click();

  await expect(objectOn(page, 'Stack of 3 notes, on top: Salt')).toBeVisible();
});

test('NOT-10 AK2: with the stack fanned out should show its notes one by one', async ({
  signIn,
  baseURL,
}) => {
  const page = await openStack(signIn, baseURL);
  const fan = bar(page).getByRole('button', { name: 'Fan out' });

  await fan.click();

  await expect(fan).toHaveAttribute('aria-pressed', 'true');
  await expect(objectOn(page, /^Note, Straw/)).toHaveCount(3);
});

test('NOT-10 AK2: with the stack shuffled should put another note on top and keep all of them', async ({
  signIn,
  baseURL,
}) => {
  const page = await openStack(signIn, baseURL);
  await bar(page).getByRole('button', { name: 'Shuffle or sort' }).click();
  await fixChance(page, 0);

  await page.getByRole('button', { name: 'Shuffle', exact: true }).click();

  await expect(objectOn(page, 'Stack of 3 notes, on top: Milk')).toBeVisible();
});

test('NOT-10 AK2: with the stack sorted by colour should put the first colour on top', async ({
  signIn,
  baseURL,
}) => {
  const page = await openStack(signIn, baseURL, 'Mint');
  await bar(page).getByRole('button', { name: 'Shuffle or sort' }).click();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Sort by colour' }).click();

  await expect(objectOn(page, 'Stack of 3 notes, on top: Milk')).toBeVisible();
});

test('NOT-10 AK3: with the notes laid out should cover neither each other nor anything else', async ({
  signIn,
  baseURL,
}) => {
  const page = await openStack(signIn, baseURL);

  await bar(page).getByRole('button', { name: 'Lay out all notes' }).click();

  await expect(stack(page)).toHaveCount(0);
  const notes = objectOn(page, /^Note, Straw/);
  await expect(notes).toHaveCount(3);
  const places = await Promise.all([0, 1, 2].map((index) => settledCenterOf(notes.nth(index))));
  const xs = places.map(({ x }) => Math.round(x));
  expect(new Set(xs).size).toBe(3);
});

test('ZFL-10 AK4: with a note dropped on the stack should lie on top of it', async ({
  signIn,
  baseURL,
}) => {
  const page = await openStack(signIn, baseURL);
  const { x, y } = await settledCenterOf(stack(page));
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');

  await page.mouse.click(x, y);
  await page.keyboard.type('Sugar');
  await page.keyboard.press('Escape');

  await expect(objectOn(page, 'Stack of 4 notes, on top: Sugar')).toBeVisible();
  // At another place, because twice at the same one would open the note for writing.
  await page.mouse.click(x - 40, y - 40);
  await expect(bar(page).getByRole('button', { name: 'Next note' })).toBeVisible();
});

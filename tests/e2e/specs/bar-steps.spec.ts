import { expect, type Locator, type Page } from '@playwright/test';
import { objectsIn } from '../answers.ts';
import { clickObject, objectOn, showBoard, writingField } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const tools = (page: Page): Locator => page.getByRole('toolbar', { name: 'Text formatting' });

async function writeText(page: Page): Promise<void> {
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await page.mouse.click(400, 350);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('one two');
}

test('with the buttons beside the size should go through the list without a panel', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await mira.newPage();
  await ownPreferences(page, { level: 'advanced' });
  await showBoard(page, await createBoard(mira, baseURL, 'Steps'));
  await writeText(page);
  const size = (name: string): Locator => tools(page).getByRole('button', { name, exact: true });
  await tools(page)
    .getByRole('button', { name: /^Text size/ })
    .click();
  await expect(page.getByRole('textbox', { name: 'Own size' })).toBeFocused();
  await page.keyboard.type('14');
  await page.keyboard.press('Enter');
  await expect(size('Text size: 14')).toBeVisible();
  await expect(writingField(page)).toBeFocused();

  await size('Smaller').click();
  await expect(size('Text size: 12')).toBeVisible();
  await expect(size('Smaller')).toBeDisabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(writingField(page)).toBeFocused();

  for (let count = 0; count < 3; count += 1) await page.keyboard.press('Shift+ArrowLeft');
  await size('Larger').click();
  await page.keyboard.press('ArrowRight');
  await expect(size('Text size: –')).toBeVisible();
  await size('Larger').click();
  await page.keyboard.press('ControlOrMeta+a');
  await size('Smaller').click();
  await page.keyboard.press('ArrowLeft');
  await expect(size('Text size: –')).toBeVisible();
});

test('with more tones unfolded should paint the note, name the tone and stay unfolded', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Tones');
  const page = await mira.newPage();
  await ownPreferences(page, { level: 'advanced' });
  await showBoard(page, board);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Lend ladders');
  await page.keyboard.press('Escape');
  await expect(objectOn(page, /^Note/)).toBeVisible();
  if (!(await bar(page).isVisible())) await clickObject(page, /^Note/);
  const color = bar(page).getByRole('button', { name: 'Colour', exact: true });

  await color.click();
  await page.getByRole('button', { name: 'More tones' }).click();
  await page.getByRole('button', { name: 'Mint, dark', exact: true }).click();

  await expect
    .poll(async () => {
      const saved = await objectsIn(await mira.request.get(`/api/boards/${board}/document`));
      return saved.map(({ props }) => props['color']);
    })
    .toEqual(['#8faa9c']);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await color.click();
  await expect(page.getByRole('button', { name: 'Mint, dark', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'More tones' }).click();
  await expect(page.getByRole('group', { name: 'More tones' })).toHaveCount(0);
});

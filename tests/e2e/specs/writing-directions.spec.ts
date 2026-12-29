import { expect, type Page } from '@playwright/test';
import { clickObject, openBoardPage, statusLine, writingField } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { dialogOf, download, openExport } from '../support/export.ts';
import { savedLines } from '../typing-together.ts';

const tools = (page: Page) => page.getByRole('toolbar', { name: 'Text formatting' });
const lines = (page: Page) => writingField(page).locator('p');

async function chooseDirection(page: Page, name: string): Promise<void> {
  await tools(page).getByRole('button', { name: 'Text direction' }).click();
  await tools(page).getByRole('button', { name }).click();
}

if (needsServer) {
  test('with English only should not offer a direction, with Arabic it should', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Directions'));
    const direction = tools(page).getByRole('button', { name: 'Text direction' });

    await page.keyboard.insertText('Glue (14)');
    await expect(tools(page)).toBeVisible();
    await expect(direction).toHaveCount(0);
    await page.keyboard.insertText(' غراء');

    await expect(direction).toBeVisible();
  });

  test('with Arabic and English in one note should show each line from its side, to both people', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Directions', aylin);
    const page = await openBoardPage(mira, board);
    const theirs = await openBoardPage(aylin, board);
    await theirs.evaluate(() => {
      document.documentElement.dir = 'rtl';
    });
    await page.keyboard.insertText('Glue (14)');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('غراء Glue (14)');
    await expect(lines(page).nth(1)).toHaveAttribute('dir', 'rtl');

    await chooseDirection(page, 'Left to right');

    await expect(lines(page).nth(1)).toHaveAttribute('dir', 'ltr');
    await expect(writingField(page)).toBeFocused();
    await expect
      .poll(async () => (await savedLines(page, board)).map(({ direction }) => direction))
      .toEqual([undefined, 'ltr']);
    await clickObject(theirs, /: Glue/);
    await theirs.keyboard.press('Enter');
    await expect(lines(theirs).nth(0)).toHaveAttribute('dir', 'ltr');
    await expect(lines(theirs).nth(1)).toHaveAttribute('dir', 'ltr');
    await chooseDirection(theirs, 'Right to left');
    await expect(lines(page).nth(1)).toHaveAttribute('dir', 'rtl');
    await expect(lines(page).nth(0)).toHaveAttribute('dir', 'ltr');
  });

  test('with a chosen direction should export the line from that side', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Directions'));
    await page.keyboard.insertText('غراء Glue');
    await chooseDirection(page, 'Left to right');
    await page.keyboard.press('Escape');
    await expect(statusLine(page, 'Saved')).toBeVisible();

    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Drawing (SVG)' }).click();
    const { bytes } = await download(page);

    const svg = bytes.toString();
    expect(svg).toContain('غراء');
    expect(svg).not.toContain('direction="rtl"');
  });
}

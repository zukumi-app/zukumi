import { expect } from '@playwright/test';
import { objectsIn } from '../answers.ts';
import { clickObject, openBoardPage, showBoard, writeNotes, writingField } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

if (needsServer) {
  test('with several notes chosen should make all their words bold in one step, and show when only some are', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Text style');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Oak', 'Ash');
    const boldCount = async (): Promise<number> => {
      const objects = await objectsIn(await mira.request.get(`/api/boards/${board}/document`));
      return JSON.stringify(objects).split('"type":"bold"').length - 1;
    };
    const bar = page.getByRole('toolbar', { name: 'Selected objects' });
    const bold = page.getByRole('button', { name: 'Bold', exact: true });
    await clickObject(page, /Oak/);
    await bar.getByRole('button', { name: 'Text style', exact: true }).click();
    await bold.click();
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(boldCount).toBe(1);
    await page.keyboard.press('Escape');

    await page.keyboard.press(`${mod}+a`);
    await bar.getByRole('button', { name: 'Text style', exact: true }).click();

    await expect(bold).toHaveAttribute('aria-pressed', 'mixed');
    await expectAccessible(page, true);
    await bold.click();
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(boldCount).toBe(2);
    await page.keyboard.press('Escape');
    await page.keyboard.press(`${mod}+z`);
    await expect.poll(boldCount).toBe(1);
  });

  test('with a size that has no room in a note should show the whole size its words really have', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { level: 'advanced' });
    await showBoard(page, await createBoard(mira, baseURL, 'No room'));
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('one two');
    for (let count = 0; count < 3; count += 1) await page.keyboard.press('Shift+ArrowLeft');
    const size = page
      .getByRole('toolbar', { name: 'Text formatting' })
      .getByRole('button', { name: /^Text size/ });

    await size.click();
    await page.getByRole('textbox', { name: 'Own size' }).fill('144');
    await page.keyboard.press('Enter');

    const words = writingField(page).getByText('two', { exact: true });
    await expect(words).toHaveCSS('font-size', /^\d+px$/);
    const real = Number.parseInt(
      await words.evaluate((element) => getComputedStyle(element).fontSize),
      10,
    );
    expect(real).toBeLessThan(144);
    await expect(size).toHaveAccessibleName(`Text size: ${String(real)}`);
  });
}

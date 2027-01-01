import { expect } from '@playwright/test';
import { openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { entry, field, list, openList } from '../support/outline.ts';

if (needsServer) {
  test('BAR-02 AK1, OBJ-01 AK3: with the key for a link in the list should ask for the address there and go on writing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'List'));
    await writeNotes(page, 'Soup');
    await openList(page);
    await entry(page, 'Soup').press('F2');
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');

    await page.keyboard.press('ControlOrMeta+k');
    const address = list(page).getByRole('textbox', { name: 'Address' });
    await expect(address).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(address).toHaveCount(0);
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+k');
    await address.fill('https://example.org');
    await page.keyboard.press('Enter');

    await expect(address).toHaveCount(0);
    await expect(field(page)).toBeFocused();
    await expect(field(page).locator('[data-link="https://example.org"]')).toHaveText('Soup');
  });

  test('BAR-02 AK1, BAR-04 AK2: with F6 while writing in the list should save and lead on to the next area', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'List'));
    await writeNotes(page, 'Soup');
    await openList(page);
    await entry(page, 'Soup').press('F2');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(' and bread');

    await page.keyboard.press('F6');

    await expect(page.getByRole('banner').locator(':focus')).toHaveCount(1);
    await expect(field(page)).toHaveCount(0);
    await expect(entry(page, 'Soup and bread')).toBeVisible();
  });
}

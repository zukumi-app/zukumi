import { expect, type Page } from '@playwright/test';
import { inBoardMenu, openBoardPage, openBoardSettings, tooSmall } from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, giveRight, idOf, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const assigning = (page: Page) => page.getByRole('switch', { name: 'Assigning' });

if (needsServer) {
  test('BRD-09 AK2: with assigning switched off should show it at once to somebody who is looking, and after a reload', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = await Promise.all([signIn('mira'), signIn('jonas')]);
    const board = await createBoard(mira, baseURL, 'Repair café', jonas);
    const [page, other] = [await openBoardPage(mira, board), await openBoardPage(jonas, board)];
    await openBoardSettings(page);
    const read = await openBoardSettings(other);
    await expect(assigning(page)).toBeChecked();
    await expect(read.getByRole('definition').first()).toHaveText('On');

    await assigning(page).click();

    await expect(assigning(page)).not.toBeChecked();
    await expect(read.getByRole('definition').first()).toHaveText('Off');
    await page.reload();
    await openBoardSettings(page);
    await expect(assigning(page)).not.toBeChecked();
  });

  test('BRD-09 AK1: with the right to edit should tell all settings, but offer to change none', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = await Promise.all([signIn('mira'), signIn('jonas')]);
    const page = await openBoardPage(jonas, await createBoard(mira, baseURL, 'Plans', jonas));

    const settings = await openBoardSettings(page);

    await expect(settings.getByRole('term')).toHaveText([
      'Assigning',
      'Record who creates and changes objects',
      'Names on notes',
      'Language of the board',
      'Who may export',
      'Start view',
    ]);
    await expect(settings.getByRole('definition')).toHaveText([
      'On',
      'Off',
      'When pointing at a note',
      'English',
      'Everybody with access',
      'Whoever opens the board for the first time sees all of it.',
    ]);
    await expect(settings.getByRole('button')).toHaveCount(1);
    await expect(settings.getByRole('switch')).toHaveCount(0);
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    const view = page.getByRole('menuitem', { name: 'View', exact: true });
    await page.getByRole('banner').getByRole('button', { name: 'More', exact: true }).click();
    await view.click();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Snap to the grid' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Set as start view' })).toHaveCount(0);
  });

  test('BRD-09 AK1: with the right to view should open the settings to read', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Plans');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    const page = await openPage(emil, `/boards/${board}`);

    await (await inBoardMenu(page, 'Board settings', { within: 'Board' })).click();

    await expect(page.getByRole('dialog', { name: 'Board settings' })).toContainText(
      'Only people with full access can change them.',
    );
  });

  test('BRD-09 AK1, ZFL-02 AK6: with the start view set in the settings should say so and offer to remove it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Repair café'));
    const settings = await openBoardSettings(page);

    await settings.getByRole('button', { name: 'Set as start view' }).click();

    await expect(settings).toContainText('starts at the chosen place');
    await settings.getByRole('button', { name: 'Remove start view' }).click();
    await expect(settings).toContainText('sees all of it');
    await expect(settings.getByRole('button', { name: 'Remove start view' })).toHaveCount(0);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`BAR-06 AK1: with a switch that is off in the ${scheme} scheme should show its edge and its position`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Off'));
      await page.emulateMedia({ colorScheme: scheme });
      await openBoardSettings(page);
      await assigning(page).click();
      await expect(assigning(page)).not.toBeChecked();

      const contrasts = await assigning(page).evaluate((button) => {
        const luminance = (color: string) => {
          const [red = 0, green = 0, blue = 0] = (color.match(/[\d.]+/g) ?? []).map((part) => {
            const share = Number(part) / 255;
            return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        };
        const contrast = (one: string, other: string) => {
          const [darker = 0, lighter = 0] = [luminance(one), luminance(other)].toSorted(
            (a, b) => a - b,
          );
          return (lighter + 0.05) / (darker + 0.05);
        };
        const dialog = button.closest('[role=dialog]');
        const knob = button.firstElementChild;
        if (dialog === null || knob === null) throw new Error('The switch looks different now');
        const around = getComputedStyle(dialog).backgroundColor;
        const style = getComputedStyle(button);
        const edge = /(rgb\([^)]*\))[^,]* 1px inset/.exec(style.boxShadow)?.[1] ?? around;
        return {
          edge: contrast(edge, around),
          position: contrast(getComputedStyle(knob).backgroundColor, style.backgroundColor),
        };
      });

      expect(contrasts.edge).toBeGreaterThanOrEqual(3);
      expect(contrasts.position).toBeGreaterThanOrEqual(3);
    });

    test(`BRD-09 AK1, BAR-06 AK3: with 390 pixels in the ${scheme} scheme should fit and be accessible`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Phone'));
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 390, height: 844 });

      const settings = await openBoardSettings(page);

      await expect(settings.getByRole('switch')).toHaveCount(2);
      await settings
        .getByRole('switch', { name: 'Record who creates and changes objects' })
        .click();
      await expect(settings.getByRole('button', { name: 'Turn on' })).toBeVisible();
      expect(await overflow(page)).toBe(0);
      expect(await tooSmall(page, 24)).toEqual([]);
      await expectAccessible(page);
    });
  }
}

import { expect, type Page } from '@playwright/test';
import { showBoard, writeNotes } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** Lets the page believe that it runs on this system. */
async function pretend(page: Page, userAgent: string): Promise<void> {
  await page.addInitScript((name) => {
    Object.defineProperty(navigator, 'userAgent', { get: () => name });
  }, userAgent);
}

if (needsServer) {
  test('ZFL-12 AK1: with a Mac should print signs and give them names for screen readers', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await pretend(page, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
    await showBoard(page, await createBoard(mira, baseURL, 'Signs'));
    await writeNotes(page, 'One');

    await page.keyboard.press('?');

    const dialog = page.getByRole('dialog', { name: 'Shortcuts' });
    const redo = dialog.getByRole('definition').filter({ hasText: '⌘⇧Z' });
    await expect(redo.getByRole('img', { name: 'Command' })).toHaveText('⌘');
    await expect(redo.getByRole('img', { name: 'Shift' })).toHaveText('⇧');
    await expect(dialog.locator('kbd', { hasText: /^(Shift|Ctrl|Alt)$/ })).toHaveCount(0);
  });

  test('ZFL-12 AK1: with Windows should print words', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await pretend(page, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    await showBoard(page, await createBoard(mira, baseURL, 'Signs'));
    await writeNotes(page, 'One');

    await page.keyboard.press('?');

    const dialog = page.getByRole('dialog', { name: 'Shortcuts' });
    await expect(dialog.getByRole('definition').filter({ hasText: 'CtrlShiftZ' })).toBeVisible();
    await expect(dialog.locator('kbd', { hasText: /[⌘⇧⌥]/ })).toHaveCount(0);
  });

  test('OBJ-04 AK23, OBJ-06 AK5: with the shortcuts open should tell how to draw a straight line', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await pretend(page, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    await showBoard(page, await createBoard(mira, baseURL, 'Straight'));
    await writeNotes(page, 'One');

    await page.keyboard.press('?');

    const line = page
      .getByRole('dialog', { name: 'Shortcuts' })
      .getByText('Straight line in 45° steps: hold while drawing');
    await expect(line.locator('xpath=..').getByRole('definition')).toHaveText('Shift');
  });

  for (const [system, userAgent, key] of [
    ['Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Ctrl'],
    ['a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', '⌘'],
  ] as const) {
    test(`ZFL-07 AK2: with ${system} and the shortcuts open should tell how to drag without snapping`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await pretend(page, userAgent);
      await showBoard(page, await createBoard(mira, baseURL, 'Free'));
      await writeNotes(page, 'One');

      await page.keyboard.press('?');

      const line = page
        .getByRole('dialog', { name: 'Shortcuts' })
        .getByText('Without snapping: hold while dragging');
      await expect(line.locator('xpath=..').getByRole('definition')).toHaveText(key);
    });
  }

  test('ZFL-12 AK1: with keys for the look of a text should print them like all others', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await showBoard(page, await createBoard(mira, baseURL, 'Signs'));
    await writeNotes(page, 'One');

    await page.keyboard.press('?');

    const dialog = page.getByRole('dialog', { name: 'Shortcuts' });
    await expect(dialog.getByRole('heading', { name: 'Text', exact: true })).toBeVisible();
    const looks = await dialog.locator('kbd').evaluateAll((keys) => [
      ...new Set(
        keys.map((key) => {
          const { borderTopWidth, backgroundColor, fontFamily } = getComputedStyle(key);
          return [borderTopWidth, backgroundColor, fontFamily].join(' ');
        }),
      ),
    ]);
    expect(looks).toHaveLength(1);
  });

  for (const [wheel, isOn] of [
    ['pan', false],
    ['zoom', true],
  ] as const) {
    test(`ZFL-01 AK5: with the wheel set to ${wheel} should show the choice as ${isOn ? 'on' : 'off'}`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { wheel });
      await showBoard(page, await createBoard(mira, baseURL, 'Wheel'));

      await page.getByRole('button', { name: /^Zoom 100%/ }).click();

      const choice = page.getByRole('menuitemcheckbox', { name: /Mouse wheel zooms/ });
      await expect(choice).toBeChecked({ checked: isOn });
      await expect(choice.locator('.box')).toBeVisible();
      await expect(choice.locator('.box svg')).toHaveCount(isOn ? 1 : 0);
    });
  }
}

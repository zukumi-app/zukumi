import { expect, type Page } from '@playwright/test';
import {
  loseNote,
  objectOn,
  openBoardPage,
  showBoard,
  untilCaughtUp,
  writeNotes,
} from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { chooseColor } from '../support/colors.ts';

/** Collects from now on what the page says to screen readers. */
async function listen(page: Page): Promise<string[]> {
  const said: string[] = [];
  await page.exposeFunction('hear', (text: string) => said.push(text));
  await page.evaluate(() => {
    const region = document.querySelector('p[aria-live="polite"]');
    if (region === null) throw new Error('There is no live region');
    new MutationObserver(() => {
      hear(region.textContent);
    }).observe(region, { childList: true, characterData: true, subtree: true });
  });
  return said;
}

if (needsServer) {
  test('BAR-01 AK4: with the board open should name the canvas and say how to use it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');

    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Instructions'));

    await expect(page.getByRole('application')).toHaveAccessibleName(
      'Board. Tab moves between objects, Enter opens one for writing, F6 leads to the tools.',
    );
  });

  for (const [announceOthers, expected] of [
    [true, ['1 object changed by others.']],
    [false, []],
  ] as const) {
    test(`BAR-05 AK2: with announcements of others ${announceOthers ? 'on' : 'off'} should say ${String(expected.length)} sentence after ten seconds`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const aylin = await signIn('aylin');
      const board = await createBoard(mira, baseURL, 'Announcements', aylin);
      const other = await openBoardPage(aylin, board);
      await writeNotes(other, 'One');
      const page = await mira.newPage();
      await page.clock.install();
      await ownPreferences(page, { announceOthers });
      await Promise.all([untilCaughtUp(page), showBoard(page, board)]);
      await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
      const said = await listen(page);

      await chooseColor(other.getByRole('toolbar', { name: 'Selected objects' }), 'Mint');
      await expect(objectOn(page, 'Note, Mint: One')).toBeVisible();
      await page.clock.fastForward(10_000);

      await expect.poll(() => said.filter((text) => text.includes('by others'))).toEqual(expected);
    });
  }

  test('BAR-05 AK4: with a text that could not be saved should say so once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Announcements', aylin);
    const page = await openBoardPage(mira, board);
    const said = await listen(page);
    await loseNote(page, await openBoardPage(aylin, board), 'Important');
    const opener = page.getByRole('button', { name: 'Something was not saved' });

    await opener.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(said.filter((text) => text.includes('Something was not saved'))).toHaveLength(1);
    expect(said.filter((text) => text.startsWith('Saved'))).toEqual([]);
  });

  for (const [toolbar, leave, back] of [
    ['Tools', 'Tab', 'Shift+Tab'],
    // Nothing follows this toolbar, so a browser decides for itself where Tab leads from here.
    ['View', 'Shift+Tab', 'Tab'],
    ['Selected objects', 'Tab', 'Shift+Tab'],
  ] as const) {
    test(`BAR-04 AK2: with ${leave} pressed in "${toolbar}" should leave it, and return to the same button`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tab order'));
      await writeNotes(page, 'One');
      const bar = page.getByRole('toolbar', { name: toolbar });
      const buttons = bar.getByRole('button');
      await buttons.first().focus();
      await page.keyboard.press('ArrowRight');
      await expect(buttons.nth(1)).toBeFocused();

      await page.keyboard.press(leave);

      await expect(bar.locator(':focus')).toHaveCount(0);
      await page.keyboard.press(back);
      await expect(buttons.nth(1)).toBeFocused();
    });

    test(`BAR-04 AK2: with the arrow keys in "${toolbar}" should reach every button`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Arrows'));
      await writeNotes(page, 'One');
      const selected = page.getByRole('toolbar', { name: 'Selected objects' });
      // These load later than the others and would come after the count.
      for (const name of [/^Text size/, 'Text style']) {
        await expect(selected.getByRole('button', { name })).toBeAttached();
      }
      const buttons = page.getByRole('toolbar', { name: toolbar }).getByRole('button');
      const names = await buttons.evaluateAll((all) =>
        all.map((button) => button.getAttribute('aria-label') ?? button.textContent.trim()),
      );
      await buttons.first().focus();

      const reached: string[] = [];
      while (reached.length < names.length) {
        await page.keyboard.press('ArrowRight');
        reached.push(
          await page.evaluate(() => {
            const focused = document.activeElement;
            return focused?.getAttribute('aria-label') ?? focused?.textContent.trim() ?? '';
          }),
        );
      }

      expect(reached).toEqual([...names.slice(1), ...names.slice(0, 1)]);
    });
  }
}

test('BAR-04 AK2: with a button that comes later should stay one stop from the first moment on', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Later button'));
  await writeNotes(page, 'One');

  // Read before the next picture, because by then the new width alone leads to another look.
  const order = await page
    .getByRole('toolbar', { name: 'Selected objects' })
    .evaluate(async (bar) => {
      const later = document.createElement('button');
      bar.append(later);
      await Promise.resolve();
      return later.tabIndex;
    });

  expect(order).toBe(-1);
});

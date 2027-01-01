import { expect } from '@playwright/test';
import {
  objectOn,
  settledCenterOf,
  showBoard,
  showUnitsAsPixels,
  tabThrough,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { openEnlargedWithVote, isWholeInSight } from '../support/narrow.ts';

if (needsServer) {
  test('BAR-06 AK3: with a note selected on a page at 400 % should see every button of its bar', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'One');
    const bar = page.getByRole('toolbar', { name: 'Selected objects' });
    const buttons = bar.getByRole('button');
    // These load later than the others and would come after the count.
    for (const name of [/^Text size/, 'Text style']) {
      await expect(bar.getByRole('button', { name })).toBeAttached();
    }
    await buttons.first().focus();
    const seen: string[] = [];

    for (let left = await buttons.count(); left > 0; left -= 1) {
      const focused = bar.locator(':focus');
      const name = (await focused.getAttribute('aria-label')) ?? '';
      seen.push(name);
      await expect.poll(() => isWholeInSight(focused), { message: name }).toBe(true);
      await page.keyboard.press('ArrowRight');
    }

    expect(seen).toEqual(expect.arrayContaining(['Colour', 'Lock', 'Delete', 'More']));
  });

  test('BAR-06 AK3: with a double click where the button to delete appears should write instead of deleting', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'One');
    await showUnitsAsPixels(page);
    const remove = page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Delete' });
    const { x, y } = await settledCenterOf(remove);
    await page.keyboard.press('Escape');
    await expect(remove).toBeHidden();
    await page.mouse.click(x, y);
    // Only a bar that is there already can take the second click.
    await expect.poll(() => settledCenterOf(remove)).toEqual({ x, y });

    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });

    await expect(writingField(page)).toBeFocused();
    await expect(objectOn(page, /^Note, Straw: One/)).toBeAttached();
  });

  test('BAR-06 AK3: with a double click that wrote before should still delete with a single click', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'One');
    await showUnitsAsPixels(page);
    const remove = page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Delete' });
    const { x, y } = await settledCenterOf(remove);
    await page.keyboard.press('Escape');
    await expect(remove).toBeHidden();
    await page.mouse.dblclick(x, y);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.press('Escape');

    await remove.click();

    await expect(objectOn(page, /^Note, Straw: One/)).toHaveCount(0);
  });

  test('BAR-06 AK3: with a note being written on a page at 400 % should keep its text in sight', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 320, height: 256 });
    await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
    await writeNotes(page, 'One');

    await page.keyboard.press('Enter');

    await expect(page.getByRole('toolbar', { name: 'Text formatting' })).toBeVisible();
    const field = writingField(page);
    const isTextInSight = () =>
      field.evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        const { left, right, top, bottom } = text.getBoundingClientRect();
        return element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
      });
    await expect.poll(isTextInSight).toBe(true);
  });

  for (const { taps, does } of [
    { taps: 1, does: 'select' },
    { taps: 2, does: 'write' },
  ]) {
    test(`BAR-06 AK3: with ${String(taps)} taps of a finger where the button to delete appears should ${does} instead of deleting`, async ({
      signIn,
      baseURL,
      browser,
    }) => {
      const mira = await signIn('mira');
      const phone = await browser.newContext({
        ...(baseURL === undefined ? {} : { baseURL }),
        hasTouch: true,
        viewport: { width: 320, height: 256 },
        storageState: await mira.storageState(),
      });
      const page = await phone.newPage();
      await showBoard(page, await createBoard(mira, baseURL, 'Enlarged'));
      await writeNotes(page, 'One');
      const remove = page
        .getByRole('toolbar', { name: 'Selected objects' })
        .getByRole('button', { name: 'Delete' });
      const { x, y } = await settledCenterOf(remove);
      await page.keyboard.press('Escape');
      await expect(remove).toBeHidden();

      for (let left = taps; left > 0; left -= 1) await page.touchscreen.tap(x, y);

      await (does === 'write'
        ? expect(writingField(page)).toBeFocused()
        : expect(remove).toBeVisible());
      await expect(objectOn(page, /^Note, Straw: One/)).toBeAttached();
      await phone.close();
    });
  }

  test('BAR-06 AK3: with Tab alone on a page at 400 % should only stop at named controls that are whole in sight', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openEnlargedWithVote(mira, baseURL);
    const areas = new Set<string>();
    await page.getByRole('link', { name: 'To the overview' }).focus();

    const stops = await tabThrough(page, page.locator('body'), async (stop) => {
      const area = await stop.evaluate(
        (control) => control.closest('[data-area]')?.getAttribute('data-area') ?? '',
      );
      areas.add(area);
      // Objects lie on the board, where bars may cover them.
      if (area === 'canvas') return;
      await expect.poll(() => isWholeInSight(stop), { message: area }).toBe(true);
    });

    expect(stops).toBeLessThan(60);
    expect([...areas]).toEqual(expect.arrayContaining(['header', 'strip', 'toolbar', 'zoom']));
  });

  test('BAR-06 AK3: with the keyboard alone on a page at 400 % should see every control that has the focus', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openEnlargedWithVote(mira, baseURL);
    const seen: string[] = [];
    await objectOn(page, /^Note, Straw: One/).focus();

    for (const [area, key] of [
      ['strip', 'Tab'],
      ['toolbar', 'ArrowRight'],
      ['zoom', 'ArrowRight'],
    ] as const) {
      const parts = page.locator(`[data-area="${area}"]`);
      await expect(async () => {
        await page.keyboard.press('F6');
        await expect(parts.locator(':focus')).toHaveCount(1, { timeout: 300 });
      }).toPass();
      const count = await parts.locator('button:visible').count();
      for (let step = 0; step < count; step += 1) {
        const focused = parts.locator(':focus');
        if ((await focused.count()) === 0) break;
        const name = await focused.evaluate(
          (control) => control.getAttribute('aria-label') ?? control.textContent.trim(),
        );
        seen.push(name);
        await expect.poll(() => isWholeInSight(focused), { message: name }).toBe(true);
        // From the last control F6 leads to the next area.
        if (step < count - 1) await page.keyboard.press(key);
      }
    }

    expect(seen).toEqual(expect.arrayContaining(['End vote', 'Note', 'Redo']));
    expect(seen).toContainEqual(expect.stringMatching(/^View, zoom \d+%$/));
  });
}

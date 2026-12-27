import { expect, type Page } from '@playwright/test';
import {
  clickObject,
  expectAt,
  objectOn,
  openBoardPage,
  settledCenterOf,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** Areas of the board that the notices lie on. */
async function coveredAreas(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const notices = document.querySelector('[data-area=notice]')?.getBoundingClientRect();
    if (notices === undefined) throw new Error('There is no notice');
    return ['header', 'strip', 'selection', 'toolbar', 'zoom'].filter((name) => {
      const area = document.querySelector(`[data-area=${name}]`)?.getBoundingClientRect();
      return (
        area !== undefined &&
        notices.left < area.right &&
        notices.right > area.left &&
        notices.top < area.bottom &&
        notices.bottom > area.top
      );
    });
  });
}

if (needsServer) {
  for (const [device, viewport] of [
    ['a wide window', { width: 1280, height: 720 }],
    ['a phone', { width: 390, height: 844 }],
  ] as const) {
    test(`ZFL-13: with an object deleted on ${device} should offer to undo without covering a tool`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Notices'));
      await writeNotes(page, 'One', 'Two');
      await page.setViewportSize(viewport);

      await page.keyboard.press('Delete');

      await expect(page.getByText('1 object deleted.')).toBeVisible();
      await expect.poll(() => coveredAreas(page)).toEqual([]);
      expect(await overflow(page)).toBe(0);
      await expectAccessible(page);
      await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
      await expect(objectOn(page, 'Note, Straw: Two')).toBeVisible();
    });
  }

  test('ZFL-13: with a note selected above the toolbar should show notices elsewhere', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Notices'));
    await writeNotes(page, 'One', 'Two');
    await page.keyboard.press('Delete');
    await expect(page.getByText('1 object deleted.')).toBeVisible();
    const note = objectOn(page, 'Note, Straw: One');
    const before = await settledCenterOf(note);
    await page.mouse.move(20, 400);
    // The remaining note moves down until it reaches the toolbar.
    await page.mouse.wheel(0, -120);
    await expectAt(note, before.x, before.y + 120);

    await clickObject(page, 'Note, Straw: One');

    await expect(page.getByText('1 object deleted.')).toBeVisible();
    await expect
      .poll(async () => {
        const [below, above] = [
          await page.locator('[data-area=notice]').boundingBox(),
          await note.boundingBox(),
        ];
        if (below === null || above === null) return 'missing';
        const isApart =
          below.x >= above.x + above.width ||
          below.x + below.width <= above.x ||
          below.y >= above.y + above.height ||
          below.y + below.height <= above.y;
        return isApart ? 'apart' : 'covered';
      })
      .toBe('apart');
    expect(await coveredAreas(page)).toEqual([]);
  });
}

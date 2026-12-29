import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  objectOn,
  openBoardPage,
  settledCenterOf,
  showBoard,
  showUnitsAsPixels,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { colorAt } from '../pixels.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** Unlike the defaults of a new account in every value. */
const note = { format: 'wide', scale: 1.4, color: 'mint' };

const ways: { name: string; isEmpty: boolean; create: (page: Page) => Promise<void> }[] = [
  {
    name: 'the tool and a click',
    isEmpty: false,
    create: async (page) => {
      await page.getByRole('button', { name: 'Note', exact: true }).click();
      await page.mouse.click(290, 250);
    },
  },
  {
    name: 'the tool dragged onto the board',
    isEmpty: false,
    create: async (page) => {
      const from = await centerOf(page.getByRole('button', { name: 'Note', exact: true }));
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(290, 250, { steps: 8 });
      await page.mouse.up();
    },
  },
  {
    name: 'the key N and a click',
    isEmpty: false,
    create: async (page) => {
      await page.keyboard.press('n');
      await page.mouse.click(290, 250);
    },
  },
  { name: 'typing on an empty board', isEmpty: true, create: () => Promise.resolve() },
];

if (needsServer) {
  for (const { name, isEmpty, create } of ways) {
    test(`NOT-01 AK1, AK2: with ${name} should write into a note with the defaults of the person`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolDefaults: { note } });
      await showBoard(page, await createBoard(mira, baseURL, 'Four ways'));
      // The first note takes the place of the one that lies ready on an empty board.
      if (!isEmpty) await writeNotes(page, 'First');

      await create(page);
      await expect(writingField(page)).toBeFocused();
      await page.keyboard.type('Same');
      await page.keyboard.press('Escape');

      const created = objectOn(page, 'Note, Mint: Same');
      await expect(created).toBeVisible();
      await showUnitsAsPixels(page);
      await settledCenterOf(created);
      const box = await created.boundingBox();
      // 200 high in the usual size, a wide one is 1.7 times as wide.
      expect(box?.height).toBeCloseTo(280, 0);
      expect(box?.width).toBeCloseTo(476, 0);
    });
  }

  test('NOT-13 AK1: with a note taken should throw a stronger shadow until it is let go', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Shadow'));
    await writeNotes(page, 'One');
    await showUnitsAsPixels(page);
    const { x, y } = await settledCenterOf(objectOn(page, 'Note, Straw: One'));
    /** Below the lower edge of the note at its new place, away from its connection point. */
    const brightness = async () =>
      (await colorAt(page, x - 20, y + 114)).reduce((sum, channel) => sum + channel, 0);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y, { steps: 4 });
    await expect.poll(brightness).toBeLessThan(700);
    const held = await brightness();

    await page.mouse.up();

    await expect.poll(brightness).toBeGreaterThan(held + 15);
  });
}

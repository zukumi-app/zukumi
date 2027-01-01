import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  clickObject,
  leaveFirstNote,
  objectOn,
  openBoardPage,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { boxOf } from '../support/layout.ts';

if (needsServer) {
  for (const { name, touch } of [
    { name: 'a wide window', touch: null },
    { name: 'a touch screen', touch: { width: 390, height: 844 } },
  ]) {
    test(`OBJ-01 AK1: with a text on ${name} growing below the lower edge should keep object, text and caret together`, async ({
      signIn,
      baseURL,
      browser,
    }) => {
      const mira = await signIn('mira');
      const context = await browser.newContext({
        baseURL: baseURL ?? '',
        hasTouch: touch !== null,
        locale: 'en-GB',
        storageState: await mira.storageState(),
        viewport: touch ?? { width: 1280, height: 720 },
      });
      const page = await openBoardPage(context, await createBoard(mira, baseURL, 'Long text'));
      await leaveFirstNote(page);
      await page.getByRole('button', { name: 'Text', exact: true }).click();
      await page.mouse.click(150, 450);
      await expect(writingField(page)).toBeFocused();

      for (let line = 1; line <= 26; line += 1) {
        await page.keyboard.type(`Line ${String(line)}`);
        await page.keyboard.press('Enter');
      }
      await page.keyboard.type('End');

      const field = writingField(page);
      await expect
        .poll(async () => {
          const [object, text] = [
            await objectOn(page, /Line 1/).boundingBox(),
            await field.boundingBox(),
          ];
          return Math.abs((object?.y ?? 0) - (text?.y ?? Number.NaN));
        })
        .toBeLessThan(3);
      const last = await field.getByText('End', { exact: true }).boundingBox();
      const done = page.getByRole('button', { name: 'Done', exact: true });
      const lowest = touch === null ? 720 : (await boxOf(done)).y;
      // The sum of two rounded numbers can miss the edge by less than a thousandth of a pixel.
      expect((last?.y ?? Number.NaN) + (last?.height ?? 0)).toBeLessThan(lowest + 0.001);
      await context.close();
    });
  }

  for (const { name, change } of [
    {
      name: 'the phone turned',
      change: (page: Page) => page.setViewportSize({ width: 844, height: 390 }),
    },
    {
      name: 'the keyboard opening',
      // No browser under test shows a real one.
      change: (page: Page) =>
        page.evaluate(() => {
          const viewport = globalThis.visualViewport;
          if (viewport === null) throw new Error('This browser has no visual viewport');
          Object.defineProperty(viewport, 'height', { configurable: true, value: 450 });
          viewport.dispatchEvent(new Event('resize'));
        }),
    },
  ]) {
    test(`NOT-05 AK4: with ${name} while somebody writes should keep note and text together above the bar`, async ({
      signIn,
      baseURL,
      browser,
    }) => {
      const mira = await signIn('mira');
      const phone = await browser.newContext({
        baseURL: baseURL ?? '',
        hasTouch: true,
        locale: 'en-GB',
        storageState: await mira.storageState(),
        viewport: { width: 390, height: 844 },
      });
      const page = await openBoardPage(phone, await createBoard(mira, baseURL, 'Turned'));
      await expect(writingField(page)).toBeFocused();
      await page.keyboard.type('Ladder');
      const done = page.getByRole('button', { name: 'Done', exact: true });
      await expect(done).toBeVisible();

      await change(page);
      await page.keyboard.type(' stands');

      const note = objectOn(page, /Ladder/);
      await expect
        .poll(async () => {
          const [paper, field, bar] = [
            await centerOf(note),
            await centerOf(writingField(page)),
            await done.boundingBox(),
          ];
          const isAbove = field.y < (bar?.y ?? 0);
          return isAbove && Math.hypot(paper.x - field.x, paper.y - field.y) < 24;
        })
        .toBe(true);
      await expect(note).toBeInViewport({ ratio: 1 });
      await phone.close();
    });
  }

  test('NOT-05 AK4: with a mouse taken after writing by touch should have the whole canvas for the next text', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const tablet = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 1180, height: 820 },
    });
    const page = await openBoardPage(tablet, await createBoard(mira, baseURL, 'Two ways'));
    const heightBelow = () =>
      page.evaluate(() => {
        const [canvas, field] = ['[data-area=canvas]', '.writing-page'].map((part) =>
          document.querySelector(part)?.getBoundingClientRect(),
        );
        return (canvas?.bottom ?? Number.NaN) - (field?.bottom ?? Number.NaN);
      });
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Ladder');
    const done = page.getByRole('button', { name: 'Done', exact: true });
    await expect(done).toBeVisible();
    await expect.poll(heightBelow).toBeGreaterThan(40);
    await done.tap();
    await expect(writingField(page)).toHaveCount(0);
    // What the browser does with a mouse at hand. Only one browser lets a test change that for real.
    await page.addStyleTag({ content: '.bar.fixed { display: none !important; }' });

    await clickObject(page, /^Note, Straw: Ladder/);
    await page.keyboard.press('Enter');

    await expect(writingField(page)).toBeFocused();
    await expect.poll(heightBelow).toBe(0);
    await tablet.close();
  });

  test('NOT-05 AK4: with a touch screen should offer next note, colour and done above the keyboard', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Touch');
    await writeNotes(await openBoardPage(mira, board), 'One');
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      isMobile: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 844 },
    });
    const page = await openBoardPage(phone, board);
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: One'));
    await page.touchscreen.tap(x, y);
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    await page.touchscreen.tap(x, y);
    await expect(writingField(page)).toBeFocused();
    // As if a keyboard took the lower part of the screen. No browser under test shows a real one.
    await page.evaluate(() => {
      const viewport = globalThis.visualViewport;
      if (viewport === null) throw new Error('This browser has no visual viewport');
      Object.defineProperty(viewport, 'height', { configurable: true, value: 500 });
      viewport.dispatchEvent(new Event('resize'));
    });
    for (const name of ['Next note', 'Colour', 'Done']) {
      const lowerEdge = async () => {
        const box = await page.getByRole('button', { name, exact: true }).boundingBox();
        return box === null ? Number.NaN : box.y + box.height;
      };
      await expect.poll(lowerEdge).toBeLessThanOrEqual(500);
    }

    await page.getByRole('button', { name: 'Colour', exact: true }).tap();
    await page.getByRole('button', { name: 'Mint' }).tap();
    await expect(writingField(page)).toBeFocused();
    await page.getByRole('button', { name: 'Next note' }).tap();
    await page.keyboard.type('Two');
    await page.getByRole('button', { name: 'Done' }).tap();

    await expect(writingField(page)).toHaveCount(0);
    await expect(objectOn(page, 'Note, Mint: One')).toHaveCount(1);
    await expect(objectOn(page, 'Note, Mint: Two')).toHaveCount(1);
    await phone.close();
  });
}

import { expect } from '@playwright/test';
import { leaveFirstNote, openBoardPage, showBoard, writeNotes } from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import {
  insertIdeas,
  sides,
  widths,
  collisions,
  tools,
  boxOf,
  withholdSize,
  recordToolbar,
} from '../support/layout.ts';
import { openList } from '../support/outline.ts';
import { toggleInView } from '../support/view-menu.ts';

if (needsServer) {
  for (const toolbarSide of sides) {
    for (const handedness of ['right', 'left'] as const) {
      test(`PER-02 AK2, AK4: with the toolbar ${toolbarSide} and the ${handedness} hand should cover nothing at any width`, async ({
        signIn,
        baseURL,
      }) => {
        const mira = await signIn('mira');
        const board = await createBoard(mira, baseURL, 'Layout');
        const page = await mira.newPage();
        await ownPreferences(page, { toolbarSide, handedness, level: 'advanced' });
        await showBoard(page, board);
        await writeNotes(page, 'One');
        await page.keyboard.press('Escape');

        for (const width of widths) {
          await page.setViewportSize({ width, height: 800 });
          await expect(tools(page)).toHaveAttribute(
            'aria-orientation',
            width >= 820 && ['left', 'right'].includes(toolbarSide) ? 'vertical' : 'horizontal',
          );
          // The page arranges itself in the frame after the window has changed.
          await expect.poll(() => collisions(page), `at ${String(width)} px`).toEqual([]);
        }

        expect(await overflow(page)).toBe(0);
      });
    }
  }

  for (const handedness of ['right', 'left'] as const) {
    test(`PER-02 AK2: with the view at the top and the ${handedness} hand should open a panel beside it, down to the toolbar`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await page.setViewportSize({ width: 967, height: 759 });
      await ownPreferences(page, { handedness });
      await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
      await insertIdeas(page, 40);
      const view = page.getByRole('toolbar', { name: 'View', exact: true });
      const before = await boxOf(view);

      await page.getByRole('banner').getByRole('button', { name: 'Comments' }).click();

      const panel = page.locator('[data-area=panel]');
      await expect(panel).toBeVisible();
      const [box, bar] = [await boxOf(panel), await boxOf(tools(page))];
      expect(await boxOf(view)).toEqual(before);
      expect(box.y).toBe(before.y);
      const distance =
        handedness === 'right' ? before.x - box.x - box.width : box.x - before.x - before.width;
      expect(distance).toBeGreaterThanOrEqual(8);
      expect(distance).toBeLessThanOrEqual(16);
      await expect.poll(() => collisions(page)).toEqual([]);

      // A panel is only as high as what it shows, and the list has more than fits.
      await openList(page);

      const full = await boxOf(panel);
      expect(full.y).toBe(before.y);
      expect(bar.y - full.y - full.height).toBeGreaterThanOrEqual(0);
      expect(bar.y - full.y - full.height).toBeLessThanOrEqual(16);
      await expect.poll(() => collisions(page)).toEqual([]);
    });
  }

  for (const width of [1440, 1280, 1000]) {
    test(`PER-02 AK2: with map and panels opened at ${String(width)} px should leave the toolbar where it is`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Layout'));
      await writeNotes(page, 'One');
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => collisions(page)).toEqual([]);
      const before = await tools(page).boundingBox();

      await toggleInView(page, 'Overview map');
      await expect(page.getByRole('img', { name: /^Overview map/ })).toBeVisible();
      expect(await tools(page).boundingBox()).toEqual(before);

      const open = {
        search: () => page.getByRole('button', { name: 'Search this board', exact: true }).click(),
        frames: () => toggleInView(page, 'Frames'),
      };
      for (const [name, openPanel] of Object.entries(open)) {
        await openPanel();
        await expect(page.locator('[data-area=panel]')).toBeVisible();
        await expect.poll(() => collisions(page), name).toEqual([]);
        expect(await tools(page).boundingBox(), name).toEqual(before);
      }
    });
  }

  test('PER-02 AK5: with every size should keep the proportions and leave room to click', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Sizes');
    const measure = async (toolbarSize: string) => {
      const page = await mira.newPage();
      await ownPreferences(page, { toolbarSize, toolbarLabels: 'never' });
      await showBoard(page, board);
      const buttons = await tools(page).getByRole('button').all();
      const boxes = await Promise.all(buttons.map((button) => button.boundingBox()));
      const icon = await tools(page).locator('svg').first().boundingBox();
      const bar = await tools(page).boundingBox();
      await page.close();
      const lengths = boxes.flatMap((each) => (each === null ? [] : [each.width, each.height]));
      return { bar: bar?.height ?? 0, icon: icon?.width ?? 0, least: Math.min(...lengths) };
    };

    const [small, medium, large] = [
      await measure('small'),
      await measure('medium'),
      await measure('large'),
    ];

    expect(small.least).toBeGreaterThanOrEqual(24);
    expect([small.icon, medium.icon, large.icon]).toEqual([16, 20, 24]);
    expect([small.bar, medium.bar, large.bar]).toEqual([44, 60, 76]);
  });

  test('PER-02 AK5: with every size and level should give toolbar and view the same height, with room to click', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Sizes');

    for (const toolbarSize of ['small', 'medium', 'large']) {
      for (const level of ['simple', 'advanced']) {
        const page = await mira.newPage();
        await page.setViewportSize({ width: 1440, height: 800 });
        await ownPreferences(page, { toolbarSize, level });
        await showBoard(page, board);
        const view = page.getByRole('toolbar', { name: 'View', exact: true });
        const [bar, other] = [await tools(page).boundingBox(), await view.boundingBox()];
        const buttons = await Promise.all(
          (await view.getByRole('button').all()).map((button) => button.boundingBox()),
        );
        await page.close();

        const name = `${toolbarSize}, ${level}`;
        expect(other?.height, name).toBe(bar?.height);
        expect(other?.y, name).toBe(bar?.y);
        const heights = buttons.map((box) => box?.height ?? 0);
        expect(new Set(heights).size, name).toBe(1);
        const lengths = buttons.flatMap((box) => [box?.width ?? 0, box?.height ?? 0]);
        expect(Math.min(...lengths), name).toBeGreaterThanOrEqual(28);
      }
    }
  });

  test('PER-02 AK5: with the large size on a page 1024 px wide should show the button for more tools without scrolling', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Sizes');

    for (const level of ['simple', 'advanced']) {
      const page = await mira.newPage();
      await page.setViewportSize({ width: 1024, height: 800 });
      await ownPreferences(page, { toolbarSize: 'large', level });
      await showBoard(page, board);
      const bar = await tools(page).boundingBox();
      const more = await tools(page).getByRole('button', { name: 'Insert more' }).boundingBox();
      const view = page.getByRole('toolbar', { name: 'View', exact: true });
      const buttonWidths = await view
        .getByRole('button')
        .evaluateAll((all) => all.map((button) => button.getBoundingClientRect().width));
      await page.close();

      const right = (box: typeof bar): number => (box?.x ?? 0) + (box?.width ?? 0);
      expect(right(more), level).toBeLessThanOrEqual(right(bar));
      expect(Math.min(...buttonWidths), level).toBeGreaterThanOrEqual(28);
    }
  });

  for (const width of [1440, 1024, 768]) {
    test(`with a page ${String(width)} px wide should keep the symbols of the header together and other groups apart`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira', 'de-DE');
      const board = await createBoard(mira, baseURL, 'Kopfzeile');
      const page = await mira.newPage();
      await page.setViewportSize({ width, height: 800 });

      await page.goto(`/boards/${board}`);

      const header = page.getByRole('banner');
      await expect(header.getByRole('button', { name: 'Kopfzeile teilen' })).toBeVisible();
      const boxes = await header
        .locator('[data-part=symbols] > button:visible')
        .evaluateAll((all) =>
          all.map((button) => {
            const { left, right, width: size } = button.getBoundingClientRect();
            return { left, right, size };
          }),
        );
      expect(boxes.length).toBeGreaterThanOrEqual(3);
      for (const { size } of boxes) expect(size).toBeGreaterThanOrEqual(40);
      const distances = boxes.slice(1).map(({ left }, index) => left - (boxes[index]?.right ?? 0));
      expect(Math.max(...distances)).toBeLessThanOrEqual(4);
      const share = await header.getByRole('button', { name: 'Kopfzeile teilen' }).boundingBox();
      expect((share?.x ?? 0) - (boxes.at(-1)?.right ?? 0)).toBeGreaterThanOrEqual(12);
      expect(await overflow(page)).toBe(0);
    });
  }

  test('PER-01 AK3: with a slow answer should never show the toolbar in its usual place first', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Layout');
    const page = await mira.newPage();
    await ownPreferences(page, { toolbarSide: 'left' });
    const seen = await recordToolbar(page);

    await showBoard(page, board);

    expect(await seen()).toEqual(new Set(['vertical']));
  });

  test('PER-01 AK3: with the size of the canvas known late should wait with the toolbar for it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Layout');
    const page = await mira.newPage();
    await ownPreferences(page, { toolbarSide: 'left' });
    const seen = await recordToolbar(page);
    await withholdSize(page);
    await page.goto(`/boards/${board}`);
    await expect(
      page.getByRole('banner').getByText('Saved', { exact: true }).first(),
    ).toBeAttached();

    await page.evaluate(() => {
      globalThis.tellSize();
    });

    await expect(tools(page)).toBeVisible();
    expect(await seen()).toEqual(new Set(['vertical']));
  });

  test('PER-02 AK5: with hiding switched on should show the toolbar at its edge and with F6', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { toolbarHides: true });
    await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
    const wrapper = tools(page).locator(
      'xpath=ancestor::*[@data-away or contains(@class,"pointer-events-auto")][1]',
    );
    await leaveFirstNote(page);
    await page.mouse.move(600, 300);
    await expect(wrapper).toHaveCSS('opacity', '0');

    await page.keyboard.press('F6');

    await expect(wrapper).toHaveCSS('opacity', '1');
  });

  for (const toolbarSide of ['left', 'right'] as const) {
    test(`PER-02 AK2: with a phone held sideways, the toolbar ${toolbarSide} and a selected note should cover nothing`, async ({
      signIn,
      baseURL,
      browser,
    }) => {
      const mira = await signIn('mira');
      const phone = await browser.newContext({
        ...(baseURL !== undefined && { baseURL }),
        hasTouch: true,
        storageState: await mira.storageState(),
        viewport: { width: 844, height: 390 },
      });
      const page = await phone.newPage();
      await ownPreferences(page, { toolbarSide });
      await showBoard(page, await createBoard(mira, baseURL, 'Layout'));

      await writeNotes(page, 'One');

      await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
      await expect.poll(() => collisions(page)).toEqual([]);
      await phone.close();
    });
  }

  test('PER-02 AK4: with a narrow window for a while should return to the chosen side', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { toolbarSide: 'left' });
    const saved: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH') saved.push(request.url());
    });
    await page.setViewportSize({ width: 390, height: 800 });
    await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
    await expect(tools(page)).toHaveAttribute('aria-orientation', 'horizontal');

    await page.setViewportSize({ width: 1240, height: 800 });

    await expect(tools(page)).toHaveAttribute('aria-orientation', 'vertical');
    expect((await boxOf(tools(page))).x).toBeLessThan(30);
    expect(saved).toEqual([]);
  });

  test('WRK-02 AK2: with tools given for the phase should show only these until all are wanted', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Phase', aylin);
    const response = await mira.request.patch(`/api/boards/${board}/workshop`, {
      data: { tools: ['note'] },
      headers: { origin: baseURL ?? '' },
    });
    expect(response.ok()).toBe(true);
    const page = await aylin.newPage();
    await showBoard(page, board);
    await expect(tools(page).getByRole('button', { name: 'Note' })).toBeVisible();
    await expect(tools(page).getByRole('button', { name: 'Shape' })).toHaveCount(0);

    await tools(page).getByRole('button', { name: 'All tools' }).click();

    await expect(tools(page).getByRole('button', { name: 'Shape' })).toBeVisible();
  });

  test('BAR-08 AK1: with the toolbar on the left should have no violation', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { toolbarSide: 'left', toolbarLabels: 'never' });

    await showBoard(page, await createBoard(mira, baseURL, 'Layout'));

    await expect(tools(page)).toBeVisible();
    await expectAccessible(page);
  });
}

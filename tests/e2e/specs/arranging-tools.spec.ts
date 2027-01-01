import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { showBoard } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { tools, turnAround } from '../support/layout.ts';

const chosen = ['select', 'note', 'text', 'shape', 'connector'];

const order = (page: Page): Promise<(string | null)[]> =>
  tools(page)
    .locator('[data-tool]')
    .evaluateAll((items) => items.map((item) => item.getAttribute('data-tool')));

const tool = (page: Page, name: string): Locator => tools(page).locator(`[data-tool=${name}]`);

async function middleOf(item: Locator): Promise<{ x: number; y: number }> {
  const box = await item.boundingBox();
  if (box === null) throw new Error('The tool is not visible');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Pulls a tool with Alt held, first a little so that it follows, and lets it go. */
async function pull(page: Page, name: string, by: { x: number; y: number }): Promise<void> {
  const { x, y } = await middleOf(tool(page, name));
  await page.keyboard.down('Alt');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by.x / 2, y + by.y / 2);
  await page.mouse.move(x + by.x, y + by.y);
  await page.mouse.up();
  await page.keyboard.up('Alt');
}

type Touch = (step: 'start' | 'move' | 'end', x: number, y: number) => Promise<void>;

/** A finger on a tool. Only Chromium lets a test touch the screen as hands do. */
async function fingerOn(context: BrowserContext, page: Page, name: string): Promise<Touch> {
  if (context.browser()?.browserType().name() !== 'chromium') {
    // A browser only knows pointers that really exist.
    await tool(page, name).evaluate((item) => {
      item.setPointerCapture = () => undefined;
    });
    return (step, x, y) =>
      tool(page, name).dispatchEvent(`pointer${{ start: 'down', move: 'move', end: 'up' }[step]}`, {
        ...{
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerId: 10,
          pointerType: 'touch',
        },
        ...{ button: step === 'move' ? -1 : 0, clientX: x, clientY: y },
      });
  }
  const session = await context.newCDPSession(page);
  const types = { start: 'touchStart', move: 'touchMove', end: 'touchEnd' } as const;
  return async (step, x, y) => {
    await session.send('Input.dispatchTouchEvent', {
      type: types[step],
      touchPoints: step === 'end' ? [] : [{ x, y }],
    });
  };
}

if (needsServer) {
  test('PER-03: with Alt held should add, remove and move tools right at the toolbar', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { level: 'advanced', tools: chosen });
    await showBoard(page, await createBoard(mira, baseURL, 'Arranging'));
    await expect.poll(() => order(page)).toEqual(chosen);
    // An empty board opens a note by itself.
    const objects = page.locator('[data-object]');
    await expect(objects).toHaveCount(1);
    const first = await objects.getAttribute('data-object');
    if (first === null) throw new Error('The first note has no number');
    const marked = page.locator('[data-arranging]');
    await expect(async () => {
      await page.mouse.move(5, 300);
      await tool(page, 'note').hover();
      await page.keyboard.down('Alt');
      await expect(marked).toHaveCount(1, { timeout: 500 });
    }).toPass();
    await page.keyboard.up('Alt');
    await expect(marked).toHaveCount(0);

    await tool(page, 'text').click({ modifiers: ['Alt'] });
    await expect.poll(() => order(page)).toEqual(['select', 'note', 'shape', 'connector']);
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
    await expect.poll(() => order(page)).toEqual(chosen);

    const [from, to] = [await middleOf(tool(page, 'note')), await middleOf(tool(page, 'shape'))];
    await pull(page, 'note', { x: to.x - from.x + 4, y: 0 });
    await expect.poll(() => order(page)).toEqual(['select', 'text', 'shape', 'note', 'connector']);

    await pull(page, 'shape', { x: 0, y: -40 });
    await pull(page, 'select', { x: 0, y: -200 });
    expect(await order(page)).toEqual(['select', 'text', 'shape', 'note', 'connector']);
    await pull(page, 'shape', { x: 0, y: -120 });
    await expect.poll(() => order(page)).toEqual(['select', 'text', 'note', 'connector']);

    await tool(page, 'note').click({ modifiers: ['Alt'] });
    await expect.poll(() => order(page)).toEqual(['select', 'text', 'connector']);

    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.locator('[role=group] [data-tool=note], li [data-tool=note]').click({
      modifiers: ['Alt'],
    });
    await expect.poll(() => order(page)).toEqual(['select', 'text', 'connector', 'note']);
    await page.locator('[role=group] [data-tool=frame], li [data-tool=frame]').click({
      modifiers: ['Alt'],
    });
    await expect.poll(() => order(page)).toEqual(['select', 'text', 'connector', 'note', 'frame']);
    await expect(objects).toHaveCount(1);
    await expect(objects).toHaveAttribute('data-object', first);
  });

  test('PER-03: with the toolbar upright and from right to left should arrange along it as well', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Arranging');
    for (const toolbarSide of ['left', 'bottom'] as const) {
      const page = await mira.newPage();
      await ownPreferences(page, { level: 'advanced', tools: chosen, toolbarSide });
      await showBoard(page, board);
      await turnAround(page);
      await expect.poll(() => order(page)).toEqual(chosen);
      const from = await middleOf(tool(page, 'note'));
      const to = await middleOf(tool(page, 'shape'));
      const by = { x: (to.x - from.x) * 1.05, y: (to.y - from.y) * 1.05 };

      await expect(async () => {
        await pull(page, 'note', by);
        await expect
          .poll(() => order(page), { timeout: 500 })
          .toEqual(['select', 'text', 'shape', 'note', 'connector']);
      }).toPass();
      await page.close();
    }
  });

  test('PER-03: with a finger resting on a tool should move it', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Arranging');
    const tablet = await browser.newContext({
      storageState: await mira.storageState(),
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
      ...(baseURL === undefined ? {} : { baseURL }),
    });
    const page = await tablet.newPage();
    await ownPreferences(page, { level: 'advanced', tools: chosen });
    await showBoard(page, board);
    await expect.poll(() => order(page)).toEqual(chosen);
    const touch = await fingerOn(tablet, page, 'note');
    const from = await middleOf(tool(page, 'note'));
    const to = await middleOf(tool(page, 'shape'));

    await expect(async () => {
      await touch('start', from.x, from.y);
      try {
        await expect(page.locator('[data-arranging]')).toHaveCount(1, { timeout: 1500 });
        await touch('move', (from.x + to.x) / 2, from.y);
        await touch('move', to.x + 4, to.y);
      } finally {
        await touch('end', to.x + 4, to.y);
      }
    }).toPass();
    await expect.poll(() => order(page)).toEqual(['select', 'text', 'shape', 'note', 'connector']);
    await tablet.close();
  });
}

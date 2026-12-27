import { expect, type Locator, type Page } from '@playwright/test';
import {
  centerOf,
  clickObject,
  expectAt,
  leaveFirstNote,
  objectOn,
  openBoardPage,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const sides = ['bottom', 'left', 'right', 'top'] as const;
const widths = [1440, 1240, 1000, 820, 390];

/** Names of floating parts that touch each other or leave the window. */
async function collisions(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const parts = [...document.querySelectorAll('[data-area]')]
      .filter((part) => !['canvas', 'header'].includes(part.getAttribute('data-area') ?? ''))
      .map((part) => ({ name: part.getAttribute('data-area'), box: part.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0);
    const outside = parts.filter(
      ({ box }) =>
        box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight,
    );
    const touching = parts.flatMap((a, index) =>
      parts
        .slice(index + 1)
        .filter(
          (b) =>
            a.box.left < b.box.right &&
            b.box.left < a.box.right &&
            a.box.top < b.box.bottom &&
            b.box.top < a.box.bottom,
        )
        .map((b) => `${String(a.name)} and ${String(b.name)}`),
    );
    return [...outside.map(({ name }) => `${String(name)} outside`), ...touching];
  });
}

const tools = (page: Page) => page.getByRole('toolbar', { name: 'Tools' });

type Side = (typeof sides)[number];
type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;
/** Where everything opens that belongs to a toolbar at this side. */
const opposite = { bottom: 'top', left: 'right', right: 'left', top: 'bottom' } as const;

async function boxOf(part: Locator): Promise<Box> {
  const box = await part.boundingBox();
  if (box === null) throw new Error('Something is not shown');
  return box;
}

/** On which side of a part another one lies. `null` if they touch. */
function sideOf(part: Box, other: Box): Side | null {
  if (other.y + other.height <= part.y) return 'top';
  if (other.y >= part.y + part.height) return 'bottom';
  if (other.x + other.width <= part.x) return 'left';
  return other.x >= part.x + part.width ? 'right' : null;
}

/** The edge of the canvas the toolbar stands at. */
async function edgeOf(page: Page): Promise<Side> {
  const [bar, canvas] = [await boxOf(tools(page)), await boxOf(page.locator('[data-area=canvas]'))];
  const distances = {
    bottom: canvas.y + canvas.height - bar.y - bar.height,
    left: bar.x - canvas.x,
    right: canvas.x + canvas.width - bar.x - bar.width,
    top: bar.y - canvas.y,
  };
  const isUpright = bar.height > bar.width;
  const [first, second] = isUpright ? (['left', 'right'] as const) : (['top', 'bottom'] as const);
  return distances[first] < distances[second] ? first : second;
}

/** Keeps from the page how large the canvas is, until `tellSize` is called. */
async function withholdSize(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const waiting: (() => void)[] = [];
    let isKnown = false;
    const Observer = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class extends Observer {
      constructor(changed: ResizeObserverCallback) {
        super((entries, observer) => {
          const tell = (): void => {
            changed(entries, observer);
          };
          if (isKnown) tell();
          else waiting.push(tell);
        });
      }
    };
    const canvas = '[data-area=canvas]';
    const measured = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');
    Element.prototype.getBoundingClientRect = function (): DOMRect {
      if (!isKnown && this.matches(canvas)) return new DOMRect();
      return (measured?.value as () => DOMRect).call(this);
    };
    const tellSize = (): void => {
      isKnown = true;
      for (const tell of waiting) tell();
    };
    Object.assign(globalThis, { tellSize });
  });
}

/** Notes from the start which way the toolbar lies whenever something on the page changes. */
async function recordToolbar(page: Page): Promise<() => Promise<Set<string>>> {
  await page.addInitScript(() => {
    const seen: (string | null)[] = [];
    Object.assign(globalThis, { seen });
    new MutationObserver(() => {
      const bar = document.querySelector('[data-area=toolbar]');
      if (bar !== null) seen.push(bar.getAttribute('aria-orientation'));
    }).observe(document, { attributes: true, childList: true, subtree: true });
  });
  return async () =>
    new Set(await page.evaluate(() => (globalThis as unknown as { seen: string[] }).seen));
}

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

      await page.getByRole('button', { name: 'Overview map' }).click();
      await expect(page.getByRole('img', { name: /^Overview map/ })).toBeVisible();
      expect(await tools(page).boundingBox()).toEqual(before);

      for (const name of ['Search this board', 'Frames']) {
        await page.getByRole('button', { name, exact: true }).click();
        await expect(page.locator('[data-area=panel]')).toBeVisible();
        await expect.poll(() => collisions(page), name).toEqual([]);
        expect(await tools(page).boundingBox(), name).toEqual(before);
      }
    });
  }

  test('PER-02 AK1: with the handle dragged to each edge should dock the toolbar there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 1240, height: 800 });
    await ownPreferences(page, {});
    await showBoard(page, await createBoard(mira, baseURL, 'Layout'));

    for (const [side, x, y] of [
      ['left', 30, 430],
      ['right', 1210, 430],
      ['top', 620, 90],
      ['bottom', 620, 780],
    ] as const) {
      const from = await centerOf(page.getByRole('button', { name: 'Move the toolbar' }));
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(620, 400, { steps: 4 });
      await page.mouse.move(x, y, { steps: 4 });
      await page.mouse.up();
      await expect.poll(() => edgeOf(page), side).toBe(side);
    }
  });

  test('PER-02 AK1: with the handle let go outside the window should not go on following the pointer', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, {});
    await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
    const from = await centerOf(page.getByRole('button', { name: 'Move the toolbar' }));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(600, 330, { steps: 4 });
    const places = page.locator('.target');
    await expect(places).toHaveCount(4);

    // What the page hears when the pointer comes back: a movement without a pressed button.
    await page.evaluate(() => {
      dispatchEvent(new PointerEvent('pointermove', { clientX: 20, clientY: 330, buttons: 0 }));
    });

    await expect(places).toHaveCount(0);
    expect(await edgeOf(page)).toBe('bottom');
  });

  test('PER-02 AK1: with the arrow keys should reach the handle beside the first tool', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Layout'));
    await tools(page).getByRole('button', { name: 'Select' }).focus();

    await page.keyboard.press('ArrowLeft');

    await expect(page.getByRole('button', { name: 'Move the toolbar' })).toBeFocused();
  });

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
      const sides = boxes.flatMap((box) => (box === null ? [] : [box.width, box.height]));
      return { bar: bar?.height ?? 0, icon: icon?.width ?? 0, least: Math.min(...sides) };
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

  test('PER-02 AK1, BAR-03 AK1: with each side chosen in the menu of the handle should move the toolbar there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, {});
    await showBoard(page, await createBoard(mira, baseURL, 'Layout'));

    for (const [name, side] of [
      ['Top', 'top'],
      ['Right', 'right'],
      ['Left', 'left'],
      ['Bottom', 'bottom'],
    ] as const) {
      await page.getByRole('button', { name: 'Move the toolbar' }).press('Enter');
      await page.getByRole('menuitemcheckbox', { name }).press('Enter');
      await expect.poll(() => edgeOf(page), name).toBe(side);
    }
  });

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
      (globalThis as unknown as { tellSize: () => void }).tellSize();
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

  for (const toolbarSide of sides) {
    test(`PER-02 AK3: with the toolbar ${toolbarSide} should open shapes and names next to it`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolbarSide, toolbarLabels: 'never' });
      await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
      // A tooltip goes as soon as the focus moves.
      await leaveFirstNote(page);
      const bar = await boxOf(tools(page));
      const shape = tools(page).getByRole('button', { name: 'Shape' });

      await shape.hover();
      const name = page.getByRole('tooltip');
      await expect(name).toContainText('Shape');
      expect(sideOf(await boxOf(shape), await boxOf(name))).toBe(opposite[toolbarSide]);
      await shape.click();

      const shapes = await boxOf(page.getByRole('group', { name: 'Choose a shape' }));
      expect(sideOf(bar, shapes)).toBe(opposite[toolbarSide]);
    });

    test(`PER-02 AK3: with a note dragged out of the toolbar ${toolbarSide} should put it on the board`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolbarSide });
      await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
      await leaveFirstNote(page);
      const from = await centerOf(tools(page).getByRole('button', { name: 'Note' }));

      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(600, 330, { steps: 8 });
      await page.mouse.up();

      await expect(writingField(page)).toBeFocused();
      await page.keyboard.type('Dropped');
      await page.keyboard.press('Escape');
      await expectAt(objectOn(page, 'Note, Straw: Dropped'), 600, 330);
    });

    test(`PER-02 AK2: with the toolbar ${toolbarSide}, map, panel and a selected note should cover nothing`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await ownPreferences(page, { toolbarSide, level: 'advanced' });
      await showBoard(page, await createBoard(mira, baseURL, 'Layout'));
      await writeNotes(page, 'One');
      await page.getByRole('button', { name: 'Overview map' }).click();
      await expect(page.getByRole('img', { name: /^Overview map/ })).toBeVisible();
      await page.getByRole('button', { name: 'Frames', exact: true }).click();
      await expect(page.locator('[data-area=panel]')).toBeVisible();

      await clickObject(page, 'Note, Straw: One');

      await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
      await expect.poll(() => collisions(page)).toEqual([]);
    });
  }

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

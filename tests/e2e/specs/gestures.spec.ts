import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { centerOf, objectOn, openBoardPage, settledCenterOf, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

interface Place {
  readonly x: number;
  readonly y: number;
}
type Step = 'start' | 'move' | 'end';
type Touch = (step: Step, ...fingers: Place[]) => Promise<void>;

/** The fingers of a person. Only Chromium lets a test touch the screen as hands do. */
async function fingersOn(context: BrowserContext, page: Page): Promise<Touch> {
  if (context.browser()?.browserType().name() !== 'chromium') return eventsOf(page, 'touch');
  const session = await context.newCDPSession(page);
  const types = { start: 'touchStart', move: 'touchMove', end: 'touchEnd' } as const;
  return async (step, ...fingers) => {
    await session.send('Input.dispatchTouchEvent', {
      type: types[step],
      touchPoints: step === 'end' ? [] : fingers.map(({ x, y }, id) => ({ x, y, id })),
    });
  };
}

async function penOn(context: BrowserContext, page: Page): Promise<Touch> {
  if (context.browser()?.browserType().name() !== 'chromium') return eventsOf(page, 'pen');
  const session = await context.newCDPSession(page);
  const types = { start: 'mousePressed', move: 'mouseMoved', end: 'mouseReleased' } as const;
  return async (step, ...[tip]) => {
    if (tip === undefined) return;
    await session.send('Input.dispatchMouseEvent', {
      type: types[step],
      ...tip,
      button: 'left',
      buttons: step === 'end' ? 0 : 1,
      clickCount: 1,
      pointerType: 'pen',
    });
  };
}

/** The events the page hears of such a device, where no browser under test has the device itself. */
function eventsOf(page: Page, pointerType: 'touch' | 'pen'): Touch {
  return (step, ...fingers) =>
    page.evaluate(
      ([type, kind, places]) => {
        const canvas = document.querySelector('[data-area=canvas] [role=application]');
        // A browser only knows pointers that really exist, and these go to the canvas anyway.
        if (canvas !== null) canvas.setPointerCapture = () => undefined;
        for (const [index, { x, y }] of places.entries()) {
          canvas?.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              button: type === 'pointermove' ? -1 : 0,
              buttons: type === 'pointerup' ? 0 : 1,
              clientX: x,
              clientY: y,
              isPrimary: index === 0,
              pointerId: 10 + index,
              pointerType: kind,
              pressure: type === 'pointerup' ? 0 : 0.5,
            }),
          );
        }
      },
      [`pointer${{ start: 'down', move: 'move', end: 'up' }[step]}`, pointerType, fingers] as const,
    );
}

/** A tablet of the person, with a board that has one note. */
async function openTablet(
  browser: Browser,
  mira: BrowserContext,
  baseURL: string | undefined,
  viewport = { width: 1024, height: 768 },
): Promise<{ tablet: BrowserContext; page: Page }> {
  const board = await createBoard(mira, baseURL, 'Tablet');
  await writeNotes(await openBoardPage(mira, board), 'One');
  const tablet = await browser.newContext({
    baseURL: baseURL ?? '',
    hasTouch: true,
    locale: 'en-GB',
    storageState: await mira.storageState(),
    viewport,
  });
  const page = await openBoardPage(tablet, board);
  await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
  return { tablet, page };
}

if (needsServer) {
  test('ZFL-01 AK3: with one finger moved should move the view, also from an object', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const { tablet, page } = await openTablet(browser, await signIn('mira'), baseURL);
    const note = objectOn(page, 'Note, Straw: One');
    const { x, y } = await settledCenterOf(note);
    const touch = await fingersOn(tablet, page);

    await touch('start', { x, y });
    for (const way of [20, 60, 100, 140]) await touch('move', { x: x - way, y });
    await touch('end', { x: x - 140, y });

    await expect.poll(async () => x - (await centerOf(note)).x).toBeGreaterThan(100);
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toHaveCount(0);
    await tablet.close();
  });

  test('ZFL-01 AK3: with two fingers spread should zoom in', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const { tablet, page } = await openTablet(browser, await signIn('mira'), baseURL);
    const width = async () =>
      (await objectOn(page, 'Note, Straw: One').boundingBox())?.width ?? Number.NaN;
    const before = await width();
    const touch = await fingersOn(tablet, page);
    const apart = (way: number) => [
      { x: 512 - way, y: 250 },
      { x: 512 + way, y: 250 },
    ];

    await touch('start', ...apart(50));
    for (const way of [60, 75, 90, 100]) await touch('move', ...apart(way));
    await touch('end', ...apart(100));

    await expect.poll(width).toBeGreaterThan(before * 1.5);
    await tablet.close();
  });

  for (const device of ['finger', 'pen'] as const) {
    test(`ZFL-01 AK3: with a ${device} held on an object should open its menu`, async ({
      signIn,
      baseURL,
      browser,
    }) => {
      const { tablet, page } = await openTablet(browser, await signIn('mira'), baseURL);
      const place = await settledCenterOf(objectOn(page, 'Note, Straw: One'));
      const touch = await (device === 'pen' ? penOn : fingersOn)(tablet, page);

      await touch('start', place);

      await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
      await touch('end', place);
      await tablet.close();
    });
  }

  test('ZFL-10 AK7: with the pens draggable on a phone should still scroll their bar from a colour', async ({
    signIn,
    baseURL,
    browser,
    browserName,
  }) => {
    const { tablet, page } = await openTablet(browser, await signIn('mira'), baseURL, {
      width: 390,
      height: 844,
    });
    await page.keyboard.press('p');
    const bar = page.getByRole('toolbar', { name: 'Options for the next pen' });
    const color = bar.getByRole('group').nth(1).getByRole('button').nth(2);
    const { x, y } = await settledCenterOf(color);
    expect(await bar.evaluate((part) => part.scrollWidth - part.clientWidth)).toBeGreaterThan(40);

    // Elsewhere no finger of a test scrolls, so the browser is asked whether it would.
    if (browserName !== 'chromium') {
      await expect(color).toHaveCSS('touch-action', 'auto');
      await expect(bar).toHaveCSS('touch-action', 'auto');
      await tablet.close();
      return;
    }
    const touch = await fingersOn(tablet, page);
    await touch('start', { x, y });
    for (const way of [20, 50, 80, 110]) await touch('move', { x: x - way, y });
    await touch('end', { x: x - 110, y });

    await expect.poll(() => bar.evaluate((part) => part.scrollLeft)).toBeGreaterThan(30);
    await tablet.close();
  });

  test('ZFL-01 AK3: with an object dragged by a pen should move it', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const { tablet, page } = await openTablet(browser, await signIn('mira'), baseURL);
    const note = objectOn(page, 'Note, Straw: One');
    const { x, y } = await settledCenterOf(note);
    const pen = await penOn(tablet, page);

    await pen('start', { x, y });
    for (const way of [20, 60, 90]) await pen('move', { x: x + way, y });
    await pen('end', { x: x + 90, y });

    await expect.poll(async () => (await centerOf(note)).x - x).toBeGreaterThan(80);
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    await tablet.close();
  });
}

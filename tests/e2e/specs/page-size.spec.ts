import { expect, type Locator, type Page } from '@playwright/test';
import { openBoardPage } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const hasFingers = (page: Page) => page.context().browser()?.browserType().name() === 'chromium';

/** Two fingers on a trackpad. Only Chromium gets them in a test as from the system. */
async function pinch(page: Page, over: Locator, scaleFactor: number): Promise<void> {
  const { x, y } = await visibleCenterOf(over);
  if (!hasFingers(page)) {
    const isLeft = await isLeftToBrowser(page, { x, y }, scaleFactor > 1 ? -100 : 100);
    expect(isLeft).toBe(false);
    return;
  }
  const session = await page.context().newCDPSession(page);
  await session.send('Input.synthesizePinchGesture', {
    x: Math.round(x),
    y: Math.round(y),
    scaleFactor,
    gestureSourceType: 'mouse',
  });
  await session.detach();
}

/** The middle of what is on the screen, which an enlarged page shows only in part. */
async function visibleCenterOf(over: Locator): Promise<{ x: number; y: number }> {
  const center = await over.evaluate((element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    const seen = globalThis.visualViewport;
    if (seen === null) return null;
    return {
      x: (left + Math.min(right, seen.offsetLeft + seen.width)) / 2,
      y: (top + Math.min(bottom, seen.offsetTop + seen.height)) / 2,
    };
  });
  if (center === null) throw new Error('The browser does not tell what is on the screen');
  return center;
}

/** Whether the browser may do with the gesture what it does by itself, which is to resize the page. */
async function isLeftToBrowser(
  page: Page,
  at: { readonly x: number; readonly y: number },
  deltaY: number,
): Promise<boolean | undefined> {
  return page.evaluate(
    ([clientX, clientY, by]) =>
      document.elementFromPoint(clientX, clientY)?.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          ctrlKey: true,
          deltaY: by,
        }),
      ),
    [at.x, at.y, deltaY] as const,
  );
}

const pageScale = (page: Page) => page.evaluate(() => globalThis.visualViewport?.scale);
const zoomMenu = (page: Page) => page.getByRole('button', { name: /^Zoom \d+%/ });

if (needsServer) {
  test.describe('with two fingers on a trackpad', () => {
    test('ZFL-01: over a bar should zoom the board and never the page', async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Fingers'));
      const before = await zoomMenu(page).textContent();

      for (const over of [page.getByRole('toolbar', { name: 'Tools' }), page.getByRole('banner')]) {
        await pinch(page, over, 2);
        expect(await pageScale(page)).toBe(1);
      }

      await expect(zoomMenu(page)).not.toHaveText(before ?? '');
    });

    test('ZFL-01: over a panel should change neither the page nor the board', async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Fingers'));
      await page.getByRole('button', { name: 'Search this board', exact: true }).click();
      const panel = page.locator('[data-area=panel]');
      await expect(panel).toBeVisible();
      const before = await zoomMenu(page).textContent();

      await pinch(page, panel, 2);

      expect(await pageScale(page)).toBe(1);
      await expect(zoomMenu(page)).toHaveText(before ?? '');
    });

    test('ZFL-01: with the page already enlarged should lead back over the canvas', async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Fingers'));
      const canvas = page.locator('[data-area=canvas]');
      if (!hasFingers(page)) {
        await page.evaluate(() => {
          Object.defineProperty(globalThis.visualViewport, 'scale', { value: 2 });
        });
        expect(await isLeftToBrowser(page, await visibleCenterOf(canvas), 100)).toBe(true);
        return;
      }
      const session = await mira.newCDPSession(page);
      await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
      await expect.poll(() => pageScale(page)).toBe(2);

      await pinch(page, canvas, 0.25);

      await expect.poll(() => pageScale(page)).toBe(1);
    });
  });
}

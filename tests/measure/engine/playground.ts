import type { Page } from '@playwright/test';
// Declares what the page offers to scripts.
import type {} from '../../../packages/engine/dev/main.ts';
import type { EngineState } from '../../../packages/engine/src/index.ts';

export interface Spot {
  x: number;
  y: number;
}

/** Opens the playground at 100 % with the first objects in view, and waits until it is quiet. */
export async function openPlayground(page: Page, query = 'count=30'): Promise<void> {
  await page.goto(`/packages/engine/dev/?${query}`);
  await page.waitForFunction(() => 'playground' in window);
  await page.evaluate(() => {
    window.playground.engine.camera.jumpTo({ center: { x: 560, y: 330 }, zoom: 1 });
  });
  await quiet(page);
}

/** Resolves once no frame has been drawn for a while. */
export function quiet(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const original = window.requestAnimationFrame.bind(window);
        let timer = window.setTimeout(done, 200);
        function done(): void {
          window.requestAnimationFrame = original;
          resolve();
        }
        window.requestAnimationFrame = (callback) => {
          window.clearTimeout(timer);
          timer = window.setTimeout(done, 200);
          return original(callback);
        };
      }),
  );
}

export const state = (page: Page): Promise<EngineState | null> =>
  page.evaluate(() => window.playground.state());

/** Middle of an object on the page. */
export function middleOf(page: Page, index: number): Promise<Spot> {
  return page.evaluate((number) => {
    const { engine, ids } = window.playground;
    const rect = engine.bounds(ids()[number] ?? '');
    if (rect === null) throw new Error('There is no such object.');
    const { center, zoom } = engine.camera.view;
    return {
      x: (rect.x + rect.width / 2 - center.x) * zoom + window.innerWidth / 2,
      y: (rect.y + rect.height / 2 - center.y) * zoom + window.innerHeight / 2,
    };
  }, index);
}

export function propsOf(page: Page, index: number): Promise<Spot> {
  return page.evaluate((number) => {
    const { document, ids } = window.playground;
    const props = document().get(ids()[number] ?? '')?.props;
    return { x: props?.x ?? NaN, y: props?.y ?? NaN };
  }, index);
}

export const sizeOfDocument = (page: Page): Promise<number> =>
  page.evaluate(() => window.playground.document().size);

export async function drag(page: Page, from: Spot, to: Spot): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
}

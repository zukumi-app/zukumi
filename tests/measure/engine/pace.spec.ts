import { expect } from '@playwright/test';
import { test } from '../coverage.ts';
import { drag, middleOf, openPlayground, quiet } from './playground.ts';

declare global {
  /** What has happened in the page, in its order. */
  var seen: string[];
}

test('Q-02: with a thousand objects let go should take in the change before it draws them', async ({
  page,
}) => {
  await openPlayground(page, 'count=1000&bare');
  await page.evaluate(() => {
    const { engine, ids } = window.playground;
    engine.camera.show('all');
    engine.select(ids());
  });
  await quiet(page);
  const from = await middleOf(page, 40);
  await drag(page, from, { x: from.x + 60, y: from.y + 30 });
  await quiet(page);
  // What happens from the moment of letting go to the first drawing after it.
  await page.evaluate(() => {
    const seen: string[] = [];
    globalThis.seen = seen;
    const { prototype } = WebGL2RenderingContext;
    const draw = Reflect.get(prototype, 'drawArraysInstanced');
    prototype.drawArraysInstanced = function (...parameters) {
      seen.push('drawing');
      draw.apply(this, parameters);
    };
    window.addEventListener(
      'pointerup',
      () => {
        seen.push('let go');
      },
      { capture: true },
    );
    const count = (): void => {
      seen.push('picture');
      window.requestAnimationFrame(count);
    };
    window.requestAnimationFrame(count);
  });

  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => globalThis.seen.includes('drawing'))).toBe(true);

  const seen = await page.evaluate(() => globalThis.seen);
  const after = seen.slice(seen.indexOf('let go') + 1);
  expect(after.slice(0, after.indexOf('drawing'))).toEqual(['picture', 'picture']);
});

test('Q-02: with a large change before every picture should still draw at least every second one', async ({
  page,
}) => {
  await openPlayground(page, 'count=1000&bare');

  const drawn = await page.evaluate(
    () =>
      new Promise<boolean[]>((resolve) => {
        const { engine, ids } = window.playground;
        const all = new Set(ids());
        const pictures: boolean[] = [];
        const { prototype } = WebGL2RenderingContext;
        const draw = Reflect.get(prototype, 'drawArraysInstanced');
        prototype.drawArraysInstanced = function (...parameters) {
          pictures[pictures.length - 1] = true;
          draw.apply(this, parameters);
        };
        const next = (): void => {
          if (pictures.length === 20) {
            resolve(pictures);
            return;
          }
          pictures.push(false);
          // Something has to look different, or there would be nothing to draw.
          const { center, zoom } = engine.camera.view;
          engine.camera.jumpTo({ center: { x: center.x + 1, y: center.y }, zoom });
          engine.invalidate(all);
          window.requestAnimationFrame(next);
        };
        window.requestAnimationFrame(next);
      }),
  );

  // The first change is only drawn after the first picture.
  const pairs = drawn.slice(1, -1).map((isDrawn, index) => isDrawn || drawn[index + 2] === true);
  expect(pairs).not.toContain(false);
});

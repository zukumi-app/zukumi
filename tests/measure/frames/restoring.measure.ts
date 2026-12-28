import { expect, test } from '@playwright/test';
import { openPlayground, quiet, state } from '../engine/playground.ts';
import { record } from '../record.ts';

/** Longest time until the board is drawn again. */
const limit = 2000;

declare global {
  interface Window {
    /** Moments of all pictures drawn since the graphics were lost. */
    drawn: number[];
  }
}

test('ZFL-15 AK1: the reference board after the graphics context is lost', async ({ page }) => {
  await page.addInitScript(() => {
    window.drawn = [];
    const { prototype } = WebGL2RenderingContext;
    const draw = Reflect.get(prototype, 'drawArraysInstanced');
    prototype.drawArraysInstanced = function (...parameters) {
      draw.apply(this, parameters);
      if (!this.isContextLost()) window.drawn.push(performance.now());
    };
  });
  await openPlayground(page, 'bare&count=30');
  await page.evaluate(() => {
    window.playground.loadReference(5000);
    window.playground.engine.camera.show('all');
  });
  await quiet(page);

  const lostAt = await page.evaluate(() => {
    const canvas = [...document.querySelectorAll('canvas')].find(
      (element) => element.getContext('webgl2') !== null,
    );
    window.drawn = [];
    const at = performance.now();
    canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    return at;
  });
  await expect
    .poll(async () => (await state(page))?.graphics, { intervals: [20] })
    .toBe('restoring');
  await expect.poll(async () => (await state(page))?.graphics, { timeout: 20_000 }).toBe('ok');
  await quiet(page);

  const drawn = await page.evaluate(() => window.drawn);
  const [first = NaN, last = NaN] = [drawn[0], drawn.at(-1)];
  const measured = {
    ...{ requirement: 'ZFL-15 AK1', subject: 'reference board, 5,000 objects of all kinds' },
    unit: 'ms',
  } as const;
  record(
    { ...measured, key: 'drawn again', value: first - lostAt, limit },
    { ...measured, key: 'all texts drawn again', value: last - lostAt, limit: null },
  );
  process.stdout.write(
    `\nZFL-15 AK1: drawn again after ${(first - lostAt).toFixed(0)} ms, last picture after ${(last - lostAt).toFixed(0)} ms\n`,
  );
  expect(first - lostAt).toBeLessThanOrEqual(limit);
});

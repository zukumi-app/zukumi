import { expect, type Page } from '@playwright/test';
import type { View } from '../../../packages/engine/src/index.ts';
import { test } from '../coverage.ts';
import { openPlayground, state } from './playground.ts';

const far = { center: { x: 6000, y: 330 }, zoom: 1 };

/** What each picture shows after the command, until the view has come to rest. */
function picturesOf(page: Page, to: View): Promise<{ view: View; goal: View }[]> {
  return page.evaluate(async (there) => {
    const { playground } = window;
    const pictures: { view: View; goal: View }[] = [];
    playground.engine.camera.glideTo(there);
    for (let left = 200; left > 0; left -= 1) {
      await new Promise((resolve) => {
        requestAnimationFrame(resolve);
      });
      const shown = playground.state();
      if (shown === null) continue;
      pictures.push({ view: shown.view, goal: shown.goal });
      if (shown.view.center.x === there.center.x && shown.view.zoom === there.zoom) break;
    }
    return pictures;
  }, to);
}

test('ZFL-02: with a place far away should glide there, and name only the goal to others', async ({
  page,
}) => {
  await openPlayground(page);

  const pictures = await picturesOf(page, far);

  const places = pictures.map(({ view }) => view.center.x);
  expect(places.length).toBeGreaterThan(3);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  expect(pictures.at(-1)?.view).toEqual(far);
  // The very first report can still be of the picture before the command.
  expect(new Set(pictures.slice(1).map(({ goal }) => goal.center.x))).toEqual(new Set([6000]));
});

test('BAR-06: with less motion wanted should be there with the next picture', async ({ page }) => {
  await openPlayground(page, 'count=30&reduced');

  const pictures = await picturesOf(page, far);

  expect(pictures.length).toBeLessThanOrEqual(2);
  expect(pictures.at(-1)?.view).toEqual(far);
});

test('Q-08: with the wheel turned on the way should follow the hand and forget the goal', async ({
  page,
}) => {
  await openPlayground(page);

  const stopped = await page.evaluate(async (there) => {
    const { engine } = window.playground;
    engine.camera.glideTo(there);
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    const wheel = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
    document.querySelector('[role=application]')?.dispatchEvent(wheel);
    return engine.camera.view;
  }, far);

  expect(stopped.center.x).toBeLessThan(far.center.x);
  await expect.poll(async () => (await state(page))?.view).toEqual(stopped);
  await expect.poll(async () => (await state(page))?.goal).toEqual(stopped);
});

test('OBJ-01: with writing begun on the way should be at the goal with the next picture', async ({
  page,
}) => {
  await openPlayground(page);

  const shown = await page.evaluate(async (there) => {
    const { engine, ids } = window.playground;
    engine.camera.glideTo(there);
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    const session = engine.beginWriting(ids()[0] ?? '', 'text');
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    session.end();
    return window.playground.state()?.view;
  }, far);

  expect(shown).toEqual(far);
});

test('WRK-08: with a click while a slide comes into sight should still show the whole slide', async ({
  page,
}) => {
  await openPlayground(page);
  const goal = await page.evaluate(() => {
    const { engine, ids } = window.playground;
    const slide = ids()[20] ?? '';
    engine.camera.jumpTo({ center: { x: -4000, y: 0 }, zoom: 1 });
    engine.update({ slide });
    engine.camera.fill(slide);
    return engine.camera.view;
  });

  await page.mouse.click(600, 300);

  await expect.poll(async () => (await state(page))?.view).toEqual(goal);
});

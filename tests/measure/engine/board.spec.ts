import { expect } from '@playwright/test';
import { sampleObject } from '../../../packages/engine/dev/sample.ts';
import { test } from '../coverage.ts';
import {
  drag,
  middleOf,
  openPlayground,
  propsOf,
  quiet,
  sizeOfDocument,
  state,
} from './playground.ts';

test('ZFL-01 AK3: with the wheel should move the view, and with Ctrl zoom at the pointer', async ({
  page,
}) => {
  await openPlayground(page);
  await page.mouse.move(300, 200);

  await page.mouse.wheel(30, 50);
  await expect.poll(async () => (await state(page))?.view.center).toEqual({ x: 590, y: 380 });
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);

  await expect.poll(async () => (await state(page))?.view.zoom).toBeCloseTo(Math.exp(0.2), 5);
  const { center, zoom } = (await state(page))?.view ?? { center: { x: 0, y: 0 }, zoom: 1 };
  expect((290 - center.x) * zoom + 600).toBeCloseTo(300, 3);
  expect((200 - center.y) * zoom + 380).toBeCloseTo(200, 3);
});

for (const button of ['middle', 'right'] as const) {
  test(`ZFL-01 AK3: with the ${button} button dragged should move the view, even over an object`, async ({
    page,
  }) => {
    await openPlayground(page);
    const before = await propsOf(page, 9);
    const { x, y } = await middleOf(page, 9);

    await page.mouse.move(x, y);
    await page.mouse.down({ button });
    await page.mouse.move(x + 100, y + 50, { steps: 4 });
    await page.mouse.up({ button });

    await expect.poll(async () => (await state(page))?.view.center).toEqual({ x: 460, y: 280 });
    expect(await propsOf(page, 9)).toEqual(before);
  });
}

test('ZFL-01 AK3: with the space bar held should move the view with the left button', async ({
  page,
}) => {
  await openPlayground(page);
  const before = await propsOf(page, 9);
  const { x, y } = await middleOf(page, 9);

  await page.keyboard.down(' ');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 100, y + 50, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up(' ');

  await expect.poll(async () => (await state(page))?.view.center).toEqual({ x: 460, y: 280 });
  expect(await propsOf(page, 9)).toEqual(before);
});

test('ZFL-05 AK1: with a drag should save the final position once', async ({ page }) => {
  await openPlayground(page);
  const from = await middleOf(page, 9);
  const before = await propsOf(page, 9);

  await drag(page, from, { x: from.x + 120, y: from.y + 40 });
  const during = await propsOf(page, 9);
  await page.mouse.up();

  expect(during).toEqual(before);
  expect(await propsOf(page, 9)).toEqual({ x: before.x + 120, y: before.y + 40 });
});

test('ZFL-05 AK3: with a pointer resting at the edge should move the view along', async ({
  page,
}) => {
  await openPlayground(page);
  const from = await middleOf(page, 9);
  await drag(page, from, { x: 1195, y: from.y });

  await expect.poll(async () => (await state(page))?.view.center.x ?? 0).toBeGreaterThan(700);

  await page.mouse.up();
  const { x } = await propsOf(page, 9);
  const { center } = (await state(page))?.view ?? { center: { x: 0 } };
  // The object is still under the pointer, wherever the view has gone meanwhile.
  expect(Math.abs(x + 100 - (center.x + 595))).toBeLessThan(20);
});

test('ZFL-10 AK1: with a tool dragged onto the board should place its object there', async ({
  page,
}) => {
  await openPlayground(page);
  // Next to other objects it would line up with them instead.
  await page.evaluate(() => {
    window.playground.loadObjects([]);
  });
  const button = await page.getByRole('button', { name: 'note' }).boundingBox();
  const from = { x: (button?.x ?? 0) + 10, y: (button?.y ?? 0) + 10 };

  await drag(page, from, { x: 900, y: 300 });
  await page.mouse.up();

  expect(await sizeOfDocument(page)).toBe(1);
  // The middle of the note is under the pointer, but for the way to the next whole pixel.
  const { x, y } = await propsOf(page, 0);
  expect(Math.abs(x - 760)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(y - 150)).toBeLessThanOrEqual(0.5);
  await expect.poll(async () => (await state(page))?.selection.length).toBe(1);
  await expect(page.locator('#writer')).toBeFocused();
});

test('with the shape tool dragged over the board should draw a shape of that size', async ({
  page,
}) => {
  await openPlayground(page);
  await page.evaluate(() => {
    window.playground.engine.setTool('shape', false);
  });

  await drag(page, { x: 900, y: 300 }, { x: 1050, y: 380 });
  const during = await sizeOfDocument(page);
  await page.mouse.up();

  const size = await page.evaluate(() => {
    const { engine, ids } = window.playground;
    return engine.bounds(ids()[30] ?? '');
  });
  expect(during).toBe(30);
  expect(size).toMatchObject({ width: 150, height: 80 });
});

test('with a tool waiting should show its object under the pointer until Escape', async ({
  page,
}) => {
  await openPlayground(page, 'count=30&bare');
  await page.mouse.move(900, 300);
  await quiet(page);
  const before = await page.screenshot();

  await page.evaluate(() => {
    window.playground.engine.setTool('shape', false);
  });
  await quiet(page);
  const waiting = await page.screenshot();
  await page.evaluate(() => {
    window.playground.engine.run({ type: 'cancel' });
  });
  await quiet(page);

  expect(waiting.equals(before)).toBe(false);
  expect((await page.screenshot()).equals(before)).toBe(true);
});

test('ZFL-10 AK3: with a tool let go over the toolbar should leave nothing', async ({ page }) => {
  await openPlayground(page);
  const button = await page.getByRole('button', { name: 'note' }).boundingBox();
  const from = { x: (button?.x ?? 0) + 10, y: (button?.y ?? 0) + 10 };
  await drag(page, from, { x: 900, y: 300 });

  await page.mouse.move(from.x + 60, from.y);
  await page.mouse.up();

  expect(await sizeOfDocument(page)).toBe(30);
  expect((await state(page))?.selection).toEqual([]);
});

test('with nothing changing should not draw at all', async ({ page }) => {
  await openPlayground(page);

  const frames = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const original = window.requestAnimationFrame.bind(window);
        let count = 0;
        window.requestAnimationFrame = (callback) => {
          count += 1;
          return original(callback);
        };
        window.setTimeout(() => {
          resolve(count);
        }, 700);
      }),
  );

  expect(frames).toBe(0);
});

test('ZFL-03 AK1: with the zoom at rest should be sharp after 150 ms', async ({ page }) => {
  await openPlayground(page, 'count=1000&bare');
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const { engine } = window.playground;
        engine.camera.jumpTo({ center: { x: 2000, y: 2000 }, zoom: 0.43 });
        window.setTimeout(resolve, 150);
      }),
  );
  const early = await page.screenshot();

  await quiet(page);

  expect(early.equals(await page.screenshot())).toBe(true);
});

test('PER-06 AK1: with another colour scheme should change at once', async ({ page }) => {
  await openPlayground(page, 'count=0&bare');
  const light = await page.screenshot({ clip: { x: 8, y: 8, width: 8, height: 8 } });

  await page.evaluate(() => {
    window.playground.engine.update({ theme: 'dark' });
  });
  await quiet(page);

  const dark = await page.screenshot({ clip: { x: 8, y: 8, width: 8, height: 8 } });
  expect(light.equals(dark)).toBe(false);
});

test('ZFL-02 AK2: with no object in view should point to the nearest one', async ({ page }) => {
  await openPlayground(page);

  await page.evaluate(() => {
    window.playground.engine.camera.jumpTo({ center: { x: -5000, y: 100 }, zoom: 1 });
  });

  await expect.poll(async () => (await state(page))?.contentDirection).toBeCloseTo(0, 1);
});

test('ZFL-07 AK3: with an object dragged to the same distance as others should name the distance', async ({
  page,
}) => {
  await openPlayground(page);
  const row = [100, 300, 540].map((x, index) =>
    sampleObject(index + 1, 'shape', { x, y: 200, width: 100, height: 100, order: 'V00000' }, ''),
  );
  // Far away. The names of distances arrive together with it.
  const table = sampleObject(4, 'table', { x: 0, y: 3000, order: 'V00000' }, '');
  await page.evaluate(
    (objects) => {
      window.playground.loadObjects(objects);
    },
    [...row, table],
  );
  await page.waitForFunction(() => {
    const { engine, ids } = window.playground;
    return engine.bounds(ids()[3] ?? '') !== null;
  });
  const from = await middleOf(page, 2);

  await drag(page, from, { x: from.x - 38, y: from.y });

  await expect(page.getByText('100', { exact: true })).toHaveCount(2);
  await page.mouse.up();
  expect((await propsOf(page, 2)).x).toBe(500);
});

test('with the code for tables out of reach should show everything else and report it', async ({
  page,
}) => {
  const reported: string[] = [];
  page.on('pageerror', ({ message }) => reported.push(message));
  await page.route('**/parts-*.js', (route) => route.abort());
  await openPlayground(page);
  const objects = (['table', 'note'] as const).map((kind, index) =>
    sampleObject(index + 1, kind, { x: 100 + index * 600, y: 100, order: 'V00000' }, ''),
  );

  await page.evaluate((shown) => {
    window.playground.loadObjects(shown);
  }, objects);

  await expect.poll(() => reported.length).toBeGreaterThan(0);
  const shown = await page.evaluate(() => {
    const { engine, ids } = window.playground;
    return ids().map((id) => engine.bounds(id) !== null);
  });
  expect(shown).toEqual([false, true]);
});

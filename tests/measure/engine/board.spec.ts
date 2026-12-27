import { expect, type Page } from '@playwright/test';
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
    Object.assign(window, { seen });
    const { prototype } = WebGL2RenderingContext;
    const draw = Reflect.get(prototype, 'drawArraysInstanced');
    prototype.drawArraysInstanced = function (...parameters) {
      seen.push('drawing');
      draw.apply(this, parameters);
    };
    window.addEventListener('pointerup', () => seen.push('let go'), { capture: true });
    const count = (): void => {
      seen.push('picture');
      window.requestAnimationFrame(count);
    };
    window.requestAnimationFrame(count);
  });

  await page.mouse.up();
  await expect
    .poll(() => page.evaluate(() => (Reflect.get(window, 'seen') as string[]).includes('drawing')))
    .toBe(true);

  const seen = await page.evaluate(() => Reflect.get(window, 'seen') as string[]);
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

/** Takes the graphics card away, as the system does when it is short of memory. */
function loseGraphics(page: Page): Promise<void> {
  return page.evaluate(() => {
    const canvas = [...document.querySelectorAll('canvas')].find((element) =>
      element.getContext('webgl2'),
    );
    canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
}

test('ZFL-15 AK1: with the graphics context lost during a drag should still save the drag', async ({
  page,
}) => {
  await openPlayground(page);
  const from = await middleOf(page, 9);
  const before = await propsOf(page, 9);
  await drag(page, from, { x: from.x + 60, y: from.y });

  await loseGraphics(page);
  await expect.poll(async () => (await state(page))?.graphics).toBe('restoring');
  await page.mouse.move(from.x + 120, from.y + 40);
  await page.mouse.up();

  expect(await propsOf(page, 9)).toEqual({ x: before.x + 120, y: before.y + 40 });
});

test('ZFL-15 AK1: with the graphics context lost while writing should keep every character', async ({
  page,
}) => {
  await openPlayground(page, 'count=1');
  const { x, y } = await middleOf(page, 0);
  await page.mouse.dblclick(x, y);
  await expect(page.locator('#writer')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');

  await page.keyboard.type('Vor');
  await loseGraphics(page);
  await page.keyboard.type(' und nach');

  const text = await page.evaluate(() => {
    const { document, ids } = window.playground;
    const { content = [] } = document().get(ids()[0] ?? '')?.texts.text?.content ?? {};
    return content
      .flatMap((paragraph) => (paragraph.content ?? []).map((run) => run.text))
      .join('');
  });
  expect(text).toBe('Vor und nach');
});

test('ZFL-15 AK1: with the graphics context lost should show the same picture within 2 s', async ({
  page,
}) => {
  // One note without emoji, which WebKit does not draw the same way twice.
  await openPlayground(page, 'count=1&bare');
  const before = await page.screenshot();

  await loseGraphics(page);
  await expect.poll(async () => (await state(page))?.graphics).toBe('restoring');

  await expect
    .poll(async () => (await state(page))?.graphics, { timeout: 2000, intervals: [100] })
    .toBe('ok');
  await quiet(page);
  expect(before.equals(await page.screenshot())).toBe(true);
});

/** Shows one note with more text than fits. */
async function openLongNote(page: Page): Promise<void> {
  await openPlayground(page, 'count=1&bare');
  await page.evaluate(() => {
    const { document, engine, ids } = window.playground;
    const [id = ''] = ids();
    const text = 'Werkzeuge gereinigt zurückbringen und in die Liste eintragen. '.repeat(12);
    document().write(id, 'text', {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
    engine.invalidate(new Set([id]));
    engine.camera.jumpTo({ center: { x: 300, y: 300 }, zoom: 1 });
  });
  await quiet(page);
}

const belowLongNote = { x: 380, y: 330, width: 60, height: 40 };

test('NOT-04 AK6: with the focus on a cut text should show all of it', async ({ page }) => {
  await openLongNote(page);
  const cut = await page.screenshot({ clip: belowLongNote });

  await page.evaluate(() => {
    window.playground.engine.run({ type: 'focus_next' });
  });
  await quiet(page);

  expect(cut.equals(await page.screenshot({ clip: belowLongNote }))).toBe(false);
});

test('NOT-04 AK6: with the pointer on a cut text should show all of it', async ({ page }) => {
  await openLongNote(page);
  const below = belowLongNote;
  const cut = await page.screenshot({ clip: below });

  await page.mouse.move(400, 200);
  await quiet(page);
  const whole = await page.screenshot({ clip: below });
  await page.mouse.move(1100, 700);
  await quiet(page);

  expect(cut.equals(whole)).toBe(false);
  expect(cut.equals(await page.screenshot({ clip: below }))).toBe(true);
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

for (const { face, files, marks } of [
  { face: 'font', files: '**/*.woff2', marks: [] },
  { face: 'italic font', files: '**/*italic*.woff2', marks: [{ type: 'italic' as const }] },
]) {
  test(`with the ${face} out of reach should still draw the text`, async ({ page }) => {
    await page.route(files, (route) => route.abort());
    await openPlayground(page, 'count=1&bare');
    const { x, y } = await middleOf(page, 0);
    const clip = { x: x - 80, y: y - 80, width: 160, height: 160 };
    const write = async (runs: { type: 'text'; text: string; marks: typeof marks }[]) => {
      await page.evaluate((content) => {
        const { document, engine, ids } = window.playground;
        const [id = ''] = ids();
        document().write(id, 'text', { type: 'doc', content: [{ type: 'paragraph', content }] });
        engine.invalidate(new Set([id]));
      }, runs);
      await quiet(page);
    };
    await write([]);
    const empty = await page.screenshot({ clip });

    await write([{ type: 'text', text: 'Leiter', marks }]);

    expect(empty.equals(await page.screenshot({ clip }))).toBe(false);
  });
}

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

import { expect, type Page } from '@playwright/test';
import { tokens } from '@zukumi/design';
import { test } from '../coverage.ts';
import { openPlayground, quiet, state } from './playground.ts';

const objects = '[data-object]';

test('BAR-01 AK1: with few objects in view should list each of them in reading order', async ({
  page,
}) => {
  await openPlayground(page);

  const canvas = page.getByRole('application', { name: 'Board' });

  await expect(canvas.locator(objects)).toHaveCount(24);
  await expect(canvas.locator(objects).first()).toHaveAccessibleName('note: Kasse schließen');
});

test('BAR-01 AK1: with more than 300 objects in view should list some and name the total', async ({
  page,
}) => {
  await openPlayground(page, 'count=1000');

  await page.evaluate(() => {
    window.playground.engine.camera.show('all');
  });

  const canvas = page.getByRole('application', { name: 'Board' });
  await expect(canvas.locator(objects)).toHaveCount(301);
  await expect(canvas).toContainText('1000 objects');
});

test('BAR-01 AK1: with more than 300 objects should list those around the focus in reading order', async ({
  page,
}) => {
  await openPlayground(page, 'count=1000');

  // Notes of the same size lie in rows, in the order of their creation.
  const nearby = await page.evaluate(() => {
    const { engine, document, ids, loadObjects } = window.playground;
    const all = ids().flatMap((each) => document().get(each) ?? []);
    loadObjects(all.filter(({ kind }) => kind === 'note'));
    engine.camera.show('all');
    engine.select([ids()[300] ?? '']);
    return ids().slice(150, 451);
  });

  await expect
    .poll(() =>
      page
        .locator(objects)
        .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-object'))),
    )
    .toEqual(nearby);
});

test('BAR-01 AK2, AK5: with the keyboard should move focus and selection separately', async ({
  page,
}) => {
  await openPlayground(page);
  const run = (type: 'focus_next' | 'toggle_focused') =>
    page.evaluate((command) => {
      window.playground.engine.run({ type: command });
    }, type);

  await run('focus_next');
  await run('toggle_focused');
  await run('focus_next');

  const focused = page.locator(`${objects}:focus`);
  await expect
    .poll(async () => (await state(page))?.focus)
    .toBe(await focused.getAttribute('data-object'));
  const current = await state(page);
  await expect(focused).not.toHaveAttribute('aria-current');
  await expect(page.locator('[aria-current=true]')).toHaveAttribute(
    'data-object',
    current?.selection[0] ?? '',
  );
  expect(current?.selection).not.toContain(current?.focus);
});

test('BAR-01 AK4: with a screen reader should be an application with named groups', async ({
  page,
}) => {
  await openPlayground(page);

  const canvas = page.getByRole('application', { name: 'Board' });

  await expect(canvas.getByRole('group', { name: 'note: Kasse schließen' }).first()).toBeAttached();
  await expect(canvas.getByRole('group')).toHaveCount(await canvas.locator(objects).count());
});

/** How many lines stand to the right of an object, where no handle is in the way. */
async function linesBeside(page: Page, object: string, color: string): Promise<number> {
  const box = await page.locator(`[data-object="${object}"]`).boundingBox();
  if (box === null) throw new Error('The object is not in view.');
  const y = Math.round(box.y + 0.3 * box.height);
  // Wide enough for three lines, but not for those of the neighbour.
  const clip = { x: box.x + box.width, y, width: 13, height: 1 };
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(
    async ([data, line]) => {
      const image = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${data}`)).blob(),
      );
      const context = new OffscreenCanvas(image.width, 1).getContext('2d');
      if (context === null) throw new Error('No canvas context for reading pixels.');
      context.fillStyle = line;
      context.fillRect(0, 0, 1, 1);
      const wanted = context.getImageData(0, 0, 1, 1).data;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, 1).data;
      const isLine = Array.from({ length: image.width }, (_, pixel) =>
        [0, 1, 2].every(
          (part) => Math.abs((pixels[4 * pixel + part] ?? 0) - (wanted[part] ?? 0)) < 40,
        ),
      );
      return isLine.filter((is, pixel) => is && isLine[pixel - 1] !== true).length;
    },
    [png, color] as const,
  );
}

for (const theme of ['light', 'dark'] as const) {
  test(`BAR-01 AK2, AK5: with the ${theme} scheme should tell focus, selection and both apart`, async ({
    page,
  }) => {
    await openPlayground(page, `count=30&bare&theme=${theme}`);
    const { focus: color } = tokens.colors[theme];
    const run = async (type: 'focus_next' | 'toggle_focused' | 'extend_focused') => {
      await page.evaluate((command) => {
        window.playground.engine.run({ type: command });
      }, type);
      await quiet(page);
      return (await state(page))?.focus ?? '';
    };

    const first = await run('focus_next');
    const inFocus = await linesBeside(page, first, color);
    await run('toggle_focused');
    const both = await linesBeside(page, first, color);
    const second = await run('focus_next');
    const selected = await linesBeside(page, first, color);
    await run('extend_focused');
    const third = await run('focus_next');

    expect({ selected, inFocus, both }).toEqual({ selected: 1, inFocus: 2, both: 3 });
    // The same with several objects selected, of which none is in focus.
    expect((await state(page))?.selection).toEqual([first, second]);
    expect(await linesBeside(page, first, color)).toBe(1);
    expect(await linesBeside(page, third, color)).toBe(2);
  });
}

test('BAR-01 AK5, BAR-04 AK3: with the object in focus deleted should keep the focus on the board and go on to the next object', async ({
  page,
}) => {
  await openPlayground(page);
  const run = (type: 'focus_next' | 'toggle_focused' | 'delete') =>
    page.evaluate((command) => {
      window.playground.engine.run({ type: command });
    }, type);
  const names = await page
    .locator(objects)
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-object')));
  const gone = names[1] ?? '';
  await run('focus_next');
  await run('focus_next');
  // The page hears of the focus one frame later.
  await expect.poll(async () => (await state(page))?.focus).toBe(gone);
  await run('toggle_focused');

  await run('delete');

  await expect(page.locator(`[data-object="${gone}"]`)).toHaveCount(0);
  await expect(page.getByRole('application', { name: 'Board' })).toBeFocused();
  await run('focus_next');
  await expect.poll(async () => (await state(page))?.focus).toBe(names[2]);
});

test('BAR-01 AK2: with the focus set by a screen reader should follow it', async ({ page }) => {
  await openPlayground(page);
  await page.evaluate(() => {
    window.playground.engine.run({ type: 'focus_next' });
  });
  const element = page.locator(objects).nth(4);

  // Screen readers do the same, without a key that the board could hear.
  await element.evaluate((found: HTMLElement) => {
    found.focus();
  });

  const id = await element.getAttribute('data-object');
  await expect.poll(async () => (await state(page))?.focus).toBe(id);
  expect((await state(page))?.selection).toEqual([]);
});

test('BAR-01 AK2: with the menu asked for at an element should refer to its object', async ({
  page,
}) => {
  await openPlayground(page);
  const element = page.locator(objects).nth(4);

  await element.dispatchEvent('contextmenu');

  const id = await element.getAttribute('data-object');
  await expect.poll(async () => (await state(page))?.selection).toEqual([id]);
});

test('SPR-03 AK3: with a German board should mark its contents as German', async ({ page }) => {
  await openPlayground(page);

  await expect(page.getByRole('application', { name: 'Board' })).toHaveAttribute('lang', 'de');
});

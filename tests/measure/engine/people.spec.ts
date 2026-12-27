import { expect, type Page } from '@playwright/test';
import { test } from '../coverage.ts';
import { openPlayground, quiet } from './playground.ts';

interface Changes {
  pointer?: { x: number; y: number } | null;
  selects?: number;
  writes?: number;
  laser?: true;
}

function show(page: Page, changes: Changes): Promise<void> {
  const { pointer = null, selects, writes, laser } = changes;
  return page.evaluate(
    ([at, selected, written, isPointing]) => {
      const { ids, setPeople } = window.playground;
      const idOf = (index: number | null): string[] =>
        index === null ? [] : ids().slice(index, index + 1);
      setPeople([
        {
          connection: 'c1',
          account: 'p1',
          name: 'Person B',
          color: 'plum',
          label: null,
          presence: {
            pointer: at,
            selection: idOf(selected),
            writing: idOf(written)[0] ?? null,
            moving: null,
            ...(isPointing && { laser: true }),
          },
        },
      ]);
    },
    [pointer, selects ?? null, writes ?? null, laser === true] as const,
  );
}

test('ZUS-02 AK1: with a pointer on the board should show it with its name', async ({ page }) => {
  await openPlayground(page);

  await show(page, { pointer: { x: 500, y: 300 } });

  const name = page.getByText('Person B');
  await expect(name).toBeVisible();
  const box = await name.boundingBox();
  // Beside and below the tip, which is at 540, 350 on the page.
  expect(box?.x).toBeCloseTo(552, 0);
  expect(box?.y).toBeCloseTo(368, 0);
});

test('ZUS-02 AK1: with a pointer resting for 10 s should hide it', async ({ page }) => {
  await page.clock.install();
  await page.goto('/packages/engine/dev/?count=5');
  await page.waitForFunction(() => 'playground' in window);
  await show(page, { pointer: { x: 100, y: 100 } });
  await page.clock.runFor(500);
  await expect(page.getByText('Person B')).toBeVisible();

  await page.clock.runFor(10_000);

  await expect(page.getByText('Person B')).toBeHidden();
});

test('ZUS-02 AK4: with a pointer outside the view should not show it', async ({ page }) => {
  await openPlayground(page);

  await show(page, { pointer: { x: 9000, y: 300 } });
  await quiet(page);

  await expect(page.getByText('Person B')).toBeHidden();
});

test('ZUS-02 AK2: with someone writing should show the name at the object', async ({ page }) => {
  await openPlayground(page);

  await show(page, { writes: 9 });
  await quiet(page);

  const box = await page.getByText('Person B').boundingBox();
  // The object begins at 450, 223 on the board, which is 490, 273 on the page.
  expect(box?.x).toBeCloseTo(490, 0);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(267, 0);
});

test('ZUS-12 AK1: with the trail out of reach at first should show it with the next movement', async ({
  page,
}) => {
  await page.route('**/trails-*.js', (route) => route.abort(), { times: 1 });
  await openPlayground(page);
  const isRefused = page.waitForEvent('requestfailed');
  await show(page, { pointer: { x: 400, y: 300 }, laser: true });
  await isRefused;

  await show(page, { pointer: { x: 500, y: 300 }, laser: true });

  await expect(page.locator('[data-trails]')).toBeAttached();
});

import { expect, type Page } from '@playwright/test';
import { test } from '../coverage.ts';
import type { BoardObject } from '../../../packages/model/src/index.ts';
import { sampleObject } from '../../../packages/engine/dev/sample.ts';
import { drag, openPlayground, quiet, type Spot, state } from './playground.ts';

/** The board begins this far from the upper left corner of the page. */
const CORNER = { x: 100, y: 100 };
const on = (x: number, y: number): Spot => ({ x: x + CORNER.x, y: y + CORNER.y });

async function open(page: Page, ...objects: BoardObject[]): Promise<void> {
  await openPlayground(page);
  await page.evaluate(
    ({ board, center }) => {
      window.playground.loadObjects(board);
      window.playground.engine.camera.jumpTo({ center, zoom: 1 });
    },
    { board: objects, center: { x: 600 - CORNER.x, y: 380 - CORNER.y } },
  );
  await quiet(page);
}

const propsOf = (page: Page, id: string): Promise<Record<string, unknown>> =>
  page.evaluate((object) => ({ ...window.playground.document().get(object)?.props }), id);

const stack = (fan: 'closed' | 'open'): BoardObject =>
  sampleObject(1, 'stack', { x: 400, y: 100, fan, order: 'V00001' }, '');
const { id: parent } = stack('closed');
const top = sampleObject(2, 'note', { parent, rank: 'V00001', order: 'V00002' }, 'Kasse');
const low = sampleObject(3, 'note', { parent, rank: 'V00002', order: 'V00003' }, 'Lager');
const loose = sampleObject(4, 'note', { x: 0, y: 300, order: 'V00004' }, 'Tresen');

test('ZFL-10 AK4: with a note let go on a closed stack should put it on top', async ({ page }) => {
  await open(page, stack('closed'), top, low, loose);

  await drag(page, on(100, 400), on(500, 200));
  await page.mouse.up();

  const { parent: holder, rank } = await propsOf(page, loose.id);
  expect(holder).toBe(parent);
  expect(String(rank) < 'V00001').toBe(true);
});

test('NOT-10 AK1: with the top note of a closed stack dragged should move the stack', async ({
  page,
}) => {
  await open(page, stack('closed'), top, low);

  await drag(page, on(500, 200), on(300, 400));
  await page.mouse.up();

  expect((await state(page))?.selection).toEqual([parent]);
  expect(Number((await propsOf(page, parent))['x'])).toBeLessThan(300);
  expect(await propsOf(page, top.id)).toMatchObject({ parent });
});

test('NOT-10 AK2: with a note taken out of an open stack should let it go', async ({ page }) => {
  await open(page, stack('open'), top, low);

  // The top note lies on the right, half over the other one.
  await drag(page, on(600, 200), on(200, 500));
  await page.mouse.up();

  expect(await propsOf(page, top.id)).toMatchObject({ parent: null, rank: null });
  expect(await propsOf(page, low.id)).toMatchObject({ parent });
});

test('WRK-09 AK1: with a point on the board should name what a person can be dropped on', async ({
  page,
}) => {
  const frame = sampleObject(
    5,
    'frame',
    { x: 0, y: 0, width: 300, height: 600, order: 'V00000' },
    '',
  );
  await open(page, frame, loose);

  const found = await page.evaluate(
    (spots) =>
      spots.map((spot) => window.playground.engine.dropTargetAt(spot, ['note', 'card', 'frame'])),
    [on(100, 400), on(100, 100), on(700, 100)],
  );

  expect(found.map(({ object }) => object)).toEqual([loose.id, frame.id, null]);
});

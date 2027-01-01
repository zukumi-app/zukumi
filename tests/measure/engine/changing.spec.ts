import { expect, type Page } from '@playwright/test';
import { test } from '../coverage.ts';
import { encodeStroke, markerColors, type BoardObject } from '../../../packages/model/src/index.ts';
import { type Color, colorAt, difference } from '../../e2e/pixels.ts';
import { sampleObject } from '../../../packages/engine/dev/sample.ts';
import { drag, openPlayground, quiet, type Spot, state } from './playground.ts';

/** The board begins this far from the upper left corner of the page. */
const CORNER = { x: 100, y: 100 };
const on = (x: number, y: number): Spot => ({ x: x + CORNER.x, y: y + CORNER.y });
const free = (x: number, y: number) => ({ object: null, anchor: null, x, y });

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

const select = (page: Page, ids: readonly string[]): Promise<void> =>
  page.evaluate((selected) => {
    window.playground.engine.select(selected);
  }, ids);

const propsOf = (page: Page, id: string): Promise<Record<string, unknown>> =>
  page.evaluate((object) => ({ ...window.playground.document().get(object)?.props }), id);

const note = sampleObject(1, 'note', { x: 0, y: 0, order: 'V00001' }, 'Kasse');
const neighbour = sampleObject(2, 'note', { x: 500, y: 300, order: 'V00002' }, 'Lager');

test('ZFL-07 AK1: with an edge close to that of a neighbour should save it in line', async ({
  page,
}) => {
  await open(page, note, neighbour);

  await drag(page, on(100, 100), on(603, 140));
  await page.mouse.up();

  expect(await propsOf(page, note.id)).toMatchObject({ x: 500, y: 40 });
});

test('ZFL-07 AK2: with Ctrl or ⌘ held should save it where the pointer let go', async ({
  page,
}) => {
  await open(page, note, neighbour);

  await page.mouse.move(on(100, 100).x, on(100, 100).y);
  await page.mouse.down();
  await page.keyboard.down('ControlOrMeta');
  await page.mouse.move(on(603, 140).x, on(603, 140).y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('ControlOrMeta');

  expect(await propsOf(page, note.id)).toMatchObject({ x: 503, y: 40 });
});

test('ZFL-06 AK2: with two notes selected should scale them together', async ({ page }) => {
  await open(page, note, neighbour);
  await select(page, [note.id, neighbour.id]);
  await quiet(page);

  // Both reach from 0, 0 to 700, 500. The corner to take lies 8 pixels outside.
  await drag(page, on(708, 508), on(358, 258));
  await page.mouse.up();

  const [first, second] = [await propsOf(page, note.id), await propsOf(page, neighbour.id)];
  expect(first).toMatchObject({ x: 0, y: 0 });
  expect(Number(first['scale'])).toBeCloseTo(0.5, 1);
  expect(second['scale']).toBe(first['scale']);
  expect(Number(second['x'])).toBeCloseTo(500 * Number(first['scale']), 1);
});

test('OBJ-04 AK10: with the middle of a connector dragged should add a point, and remove it with a double click', async ({
  page,
}) => {
  const props = { route: 'curved', start: free(0, 200), end: free(400, 200), order: 'V00001' };
  const connector = sampleObject(3, 'connector', props, '');
  await open(page, connector);
  await select(page, [connector.id]);
  await quiet(page);

  await drag(page, on(200, 200), on(200, 260));
  await page.mouse.up();
  const { points } = await propsOf(page, connector.id);
  await quiet(page);
  await page.mouse.dblclick(on(200, 260).x, on(200, 260).y);

  expect(points).toEqual([{ at: 0.5, x: 0, y: 60 }]);
  expect(await propsOf(page, connector.id)).toMatchObject({ points: [], bend: 0 });
});

test('ZFL-02 AK3: with a press on the overview map should look there', async ({ page }) => {
  await open(page, note, sampleObject(2, 'note', { x: 4000, y: 2000, order: 'V00002' }, 'Lager'));
  await page.evaluate(() => {
    const map = document.createElement('canvas');
    map.id = 'map';
    map.style.cssText = 'position:absolute;right:20px;top:20px;width:240px;height:150px;';
    document.body.append(map);
    window.playground.engine.attachMinimap(map);
  });
  await quiet(page);

  // The far note lies in the lower right corner of the map.
  await page.locator('#map').click({ position: { x: 225, y: 130 } });

  await expect.poll(async () => (await state(page))?.view.center.x ?? 0).toBeGreaterThan(3000);
});

const marker = sampleObject(
  3,
  'stroke',
  {
    ...{ x: 40, y: 40, order: 'V00003', tool: 'marker', color: 'yellow', width: 24 },
    points: encodeStroke(
      [0, 240].map((x) => ({ x, y: 0, pressure: 0.5 })),
      { x: 0, y: 0 },
    ),
  },
  '',
);
const long = sampleObject(
  4,
  'note',
  { x: 0, y: 0, order: 'V00004' },
  'Reparaturcafé mit dem Fahrradladen planen und alle Nachbarn einladen. '.repeat(8),
);

/** How far down paper of a colour reaches in one column of the page. */
async function lowerEdge(page: Page, x: number, paper: Color): Promise<number> {
  let y = 290;
  while (y < 760 && difference(await colorAt(page, x, y), paper) < 50) y += 2;
  return y;
}

const look = (page: Page, theme: 'light' | 'dark'): Promise<void> =>
  page.evaluate((chosen) => {
    window.playground.engine.update({ theme: chosen, notePaper: 'raised' });
  }, theme);

for (const theme of ['light', 'dark'] as const) {
  test(`OBJ-06 AK3: with a marker in the hand in ${theme} should look as on the board, and nothing around it turns black`, async ({
    page,
  }) => {
    await open(page, marker);
    await look(page, theme);
    await quiet(page);
    const beside = await colorAt(page, 260, 124);
    const own = await colorAt(page, 260, 140);

    await drag(page, on(100, 40), on(140, 240));
    await quiet(page);

    expect(difference(await colorAt(page, 300, 340), own)).toBeLessThan(4);
    expect(difference(await colorAt(page, 300, 324), beside)).toBeLessThan(4);
    await page.mouse.up();
  });

  test(`NOT-14 AK2: with a raised note under the pointer in ${theme} should stay raised while it shows all of its text`, async ({
    page,
  }) => {
    await open(page, long);
    await look(page, theme);
    const paper = await colorAt(page, 104, 200);
    await page.mouse.move(200, 200);
    await quiet(page);

    // Along two columns without letters. Raised corners never stand off equally far.
    const [left, right] = [await lowerEdge(page, 108, paper), await lowerEdge(page, 292, paper)];

    expect(Math.min(left, right)).toBeGreaterThan(320);
    expect(Math.abs(left - right)).toBeGreaterThan(5);
  });
}

test('OBJ-06 AK3: with markers on a dark board should stand out clearly, each in its own colour', async ({
  page,
}) => {
  await open(
    page,
    ...markerColors.map((color, index) =>
      sampleObject(
        10 + index,
        'stroke',
        { ...marker.props, color, y: 40 + 40 * index, order: `V0001${String(index)}` },
        '',
      ),
    ),
  );
  await look(page, 'dark');
  await quiet(page);

  const board = await colorAt(page, 260, 120);
  const shown: Color[] = [];
  for (const index of markerColors.keys()) shown.push(await colorAt(page, 260, 140 + 40 * index));

  for (const [index, color] of shown.entries()) {
    expect(difference(color, board)).toBeGreaterThan(70);
    for (const other of shown.slice(index + 1))
      expect(difference(color, other)).toBeGreaterThan(20);
  }
});

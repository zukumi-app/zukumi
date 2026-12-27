import { expect, type Page } from '@playwright/test';
import { test } from '../coverage.ts';
import type { BoardObject, ConnectorEnd } from '../../../packages/model/src/index.ts';
import { sampleObject } from '../../../packages/engine/dev/sample.ts';
import { drag, openPlayground, quiet, type Spot } from './playground.ts';

/** The board begins this far from the upper left corner of the page. */
const CORNER = { x: 100, y: 100 };
const on = (x: number, y: number): Spot => ({ x: x + CORNER.x, y: y + CORNER.y });

const left = sampleObject(1, 'note', { x: 0, y: 150, order: 'V00001' }, 'Kasse');
/** Reaches from 600, 150 to 800, 350. */
const right = sampleObject(2, 'note', { x: 600, y: 150, order: 'V00002' }, 'Lager');
const upper = sampleObject(3, 'note', { x: 0, y: -80, order: 'V00003' }, 'Tresen');
const at = (object: BoardObject, anchor: ConnectorEnd['anchor'] = null): ConnectorEnd => ({
  object: object.id,
  anchor,
  x: 0,
  y: 0,
});
const connector = (number: number, start: ConnectorEnd, end: ConnectorEnd, props = {}) =>
  sampleObject(number, 'connector', { start, end, order: `V0001${String(number)}`, ...props }, '');

async function open(page: Page, ...objects: BoardObject[]): Promise<void> {
  await openPlayground(page);
  await page.evaluate(
    ({ board, center }) => {
      const { engine, loadObjects } = window.playground;
      loadObjects(board);
      engine.camera.jumpTo({ center, zoom: 1 });
      engine.select(board.filter(({ kind }) => kind === 'connector').map(({ id }) => id));
    },
    { board: objects, center: { x: 600 - CORNER.x, y: 380 - CORNER.y } },
  );
  await quiet(page);
}

function endOf(page: Page, { id }: BoardObject): Promise<ConnectorEnd | undefined> {
  return page.evaluate((object) => {
    const found = window.playground.document().get(object);
    return found?.kind === 'connector' ? found.props.end : undefined;
  }, id);
}

test('OBJ-04 AK11: with a fixed end taken to the middle of the note should no longer be fixed', async ({
  page,
}) => {
  const line = connector(4, at(left), at(right, { x: 0, y: 0.5 }), { route: 'straight' });
  await open(page, left, right, line);

  await drag(page, on(600, 250), on(700, 260));
  await page.mouse.up();

  expect(await endOf(page, line)).toMatchObject({ object: right.id, anchor: null });
});

test('OBJ-04 AK12: with an automatic end taken along the edge should stay a few pixels beside the middle', async ({
  page,
}) => {
  const line = connector(4, at(left), at(right), { route: 'straight' });
  await open(page, left, right, line);

  await drag(page, on(600, 250), on(602, 262));
  await page.mouse.up();

  const end = await endOf(page, line);
  expect(end?.anchor?.x).toBe(0);
  expect(end?.anchor?.y).toBeCloseTo(0.56, 2);
});

test('OBJ-04 AK12: with an end clicked should move it with the arrow keys', async ({ page }) => {
  const line = connector(4, at(left), at(right, { x: 0, y: 0.5 }), { route: 'straight' });
  await open(page, left, right, line);

  await page.mouse.click(on(600, 250).x, on(600, 250).y);
  await page.evaluate(() => window.playground.engine.run({ type: 'nudge', dx: 0, dy: 10 }));

  expect((await endOf(page, line))?.anchor).toEqual({ x: 0, y: 0.55 });
});

test('OBJ-04 AK13: with the direction turned should swap the tips and keep the way', async ({
  page,
}) => {
  const lines = [connector(4, at(left), at(right)), connector(5, at(upper), at(right))];
  await open(page, left, right, upper, ...lines);
  const boundsOf = (): Promise<unknown> =>
    page.evaluate(
      (ids) => ids.map((id) => window.playground.engine.bounds(id)),
      lines.map(({ id }) => id),
    );
  const before = await boundsOf();

  await page.evaluate(() => window.playground.engine.run({ type: 'reverse' }));

  const tips = await page.evaluate(
    (ids) =>
      ids.map((id) => {
        const found = window.playground.document().get(id);
        return found?.kind === 'connector' ? [found.props.startTip, found.props.endTip] : null;
      }),
    lines.map(({ id }) => id),
  );
  expect(tips).toEqual([
    ['arrow', 'none'],
    ['arrow', 'none'],
  ]);
  expect(await boundsOf()).toEqual(before);
});

import { expect, type Page } from '@playwright/test';
import { sampleObject } from '../../../packages/engine/dev/sample.ts';
import { type BoardObject, encodeStroke, markerColors } from '../../../packages/model/src/index.ts';
import { test } from '../coverage.ts';

/** Several sheets, because every one bends in its own way. Their texts stay clear of the areas. */
const notes = [
  sampleObject(1, 'note', { x: 50, y: 50, order: 'V00000', color: 'straw' }, 'Holz'),
  sampleObject(2, 'note', { x: 400, y: 50, order: 'V00001', color: 'mint' }, 'Leim'),
  sampleObject(3, 'hidden_sheet', { x: 750, y: 50, order: 'V00002', color: 'sky' }, ''),
];
const areas = [50, 400].flatMap((left, index) => [
  {
    name: `the paper of note ${String(index + 1)}`,
    left: left + 4,
    top: 64,
    right: left + 196,
    bottom: 90,
  },
  { name: `the edge of note ${String(index + 1)}`, left, top: 236, right: left + 200, bottom: 280 },
]);
areas.push({ name: 'the back of a hidden note', left: 750, top: 50, right: 950, bottom: 280 });
/**
 * The export calculates the bent sheet again instead of using the shader. Measured were 2 steps of
 * 255 at most, and single pixels at the edge and at the dots of the grid.
 */
const LARGEST_MEAN = 3;
const LARGEST_CLEAR_SHARE = 0.04;
/** Close to a corner the light differs a little more. A marker drawn for the wrong ground is over 40 off. */
const LARGEST_ON_MARKERS = 9;

for (const theme of ['light', 'dark'] as const) {
  test(`NOT-14 AK5: with raised notes in ${theme} should export them as the board shows them`, async ({
    page,
  }, testInfo) => {
    await page.goto('/tests/measure/engine/page/');
    await page.waitForFunction(() => 'exportBench' in window);

    const exported = await page.evaluate(
      ([objects, chosen]) => window.exportBench.draw(objects, chosen),
      [notes, theme] as const,
    );

    const shown = (await page.screenshot({ scale: 'device' })).toString('base64');
    for (const { name, ...area } of areas) {
      const difference = await page.evaluate(
        ([first, second, place]) => window.exportBench.compare(first, second, place),
        [shown, exported, area] as const,
      );
      testInfo.annotations.push({ type: name, description: JSON.stringify(difference) });
      expect(difference.mean, name).toBeLessThanOrEqual(LARGEST_MEAN);
      expect(difference.clear, name).toBeLessThanOrEqual(LARGEST_CLEAR_SHARE);
    }
  });
}

/** From the paper of two notes over the board between them, without the letters. */
const straight = encodeStroke(
  [0, 500].map((x) => ({ x, y: 0, pressure: 0.5 })),
  { x: 0, y: 0 },
);
const markers = markerColors.map((color, index) =>
  sampleObject(
    10 + index,
    'stroke',
    {
      ...{ x: 75, y: 75 + 32 * index, order: `V0001${String(index)}` },
      ...{ points: straight, tool: 'marker', color, width: 24 },
    },
    '',
  ),
);
const ground = sampleObject(
  20,
  'shape',
  {
    ...{ x: 270, y: 120, width: 60, height: 60, order: 'V00005', fill: 'sky', stroke: 'none' },
  },
  '',
);
const markedPlaces = markerColors.flatMap((color, index) =>
  (
    [
      ['paper', 232, 246],
      ['the board', 340, 390],
      ['another note', 403, 415],
    ] as const
  ).map(([below, left, right]) => ({
    name: `${color} on ${below}`,
    left,
    right,
    top: 68 + 32 * index,
    bottom: 82 + 32 * index,
  })),
);

for (const theme of ['light', 'dark'] as const) {
  for (const format of ['png', 'svg'] as const) {
    test(`OBJ-06 AK3, SVE-05 AK1: with markers over notes and the board in ${theme} should show them the same as ${format}`, async ({
      page,
    }) => {
      await page.goto('/tests/measure/engine/page/');
      await page.waitForFunction(() => 'exportBench' in window);
      const board = [...notes, ground, ...markers];
      const png = await page.evaluate(
        ([objects, chosen]) => window.exportBench.draw(objects, chosen),
        [board, theme] as const,
      );
      const shown = await screenshotOf(page);

      const exported = format === 'png' ? png : await svgOf(page, board, theme);

      for (const { name, ...area } of markedPlaces) {
        const difference = await page.evaluate(
          ([first, second, place]) => window.exportBench.compare(first, second, place),
          [shown, exported, area] as const,
        );
        expect(difference.mean, name).toBeLessThanOrEqual(LARGEST_ON_MARKERS);
      }
    });
  }
}

async function screenshotOf(page: Page): Promise<string> {
  return (await page.screenshot({ scale: 'device' })).toString('base64');
}

async function svgOf(
  page: Page,
  board: readonly BoardObject[],
  theme: 'light' | 'dark',
): Promise<string> {
  await page.evaluate(([objects, chosen]) => window.exportBench.showSvg(objects, chosen), [
    board,
    theme,
  ] as const);
  return screenshotOf(page);
}

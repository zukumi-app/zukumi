import { expect } from '@playwright/test';
import { sampleObject } from '../../../packages/engine/dev/sample.ts';
import { frameCorners, frameEdges, type BoardObject } from '../../../packages/model/src/index.ts';
import { test } from '../coverage.ts';

const size = { width: 230, height: 130 };
/** Every corner with every edge, and every second frame with a colour of its own. */
const frames: readonly BoardObject[] = frameEdges.flatMap((edge, row) =>
  frameCorners.map((corners, column) =>
    sampleObject(
      1 + row * frameCorners.length + column,
      'frame',
      {
        ...{ x: 30 + column * 260, y: 40 + row * 165, ...size, corners },
        ...{ edgeTop: edge, edgeRight: edge, edgeBottom: edge, edgeLeft: edge },
        ...{ order: `V000${String(row)}${String(column)}` },
        fill: (['none', 'mint', 'white', 'sky'] as const)[column],
        lineColor: (['usual', 'green', 'usual', 'blue'] as const)[column],
      },
      '',
    ),
  ),
);
/** Frames whose sides differ, below the others. */
const sides: readonly BoardObject[] = [
  { edgeBottom: 'zigzag', fill: 'white' } as const,
  { edgeBottom: 'torn', edgeRight: 'dashed', fill: 'mint' } as const,
  { corners: 'rounder', cornersAt: 'top', fill: 'sky' } as const,
  { edgeTop: 'none', edgeRight: 'none', edgeBottom: 'none', lineColor: 'green' } as const,
].map((look, column) =>
  sampleObject(
    100 + column,
    'frame',
    {
      ...{ x: 30 + column * 260, y: 40 + frameEdges.length * 165, ...size, ...look },
      order: `V0009${String(column)}`,
    },
    '',
  ),
);
const all = [...frames, ...sides];
/** Of 255 steps, on average over a frame with its line. */
const LARGEST_MEAN = 4;

for (const theme of ['light', 'dark'] as const) {
  for (const format of ['png', 'svg'] as const) {
    test(`OBJ-05, SVE-05 AK1: with every look of frames in ${theme} should show them the same as ${format}`, async ({
      page,
    }) => {
      await page.goto('/tests/measure/engine/page/');
      await page.waitForFunction(() => 'exportBench' in window);
      const png = await page.evaluate(
        ([objects, chosen]) => window.exportBench.draw(objects, chosen),
        [all, theme] as const,
      );
      const picture = async (): Promise<string> =>
        (await page.screenshot({ scale: 'device' })).toString('base64');
      const shown = await picture();
      if (format === 'svg') {
        await page.evaluate(([objects, chosen]) => window.exportBench.showSvg(objects, chosen), [
          all,
          theme,
        ] as const);
      }
      const exported = format === 'png' ? png : await picture();

      for (const { props } of all) {
        const area = {
          ...{ left: props.x - 4, top: props.y - 4 },
          ...{ right: props.x + size.width + 4, bottom: props.y + size.height + 4 },
        };
        const difference = await page.evaluate(
          ([first, second, place]) => window.exportBench.compare(first, second, place),
          [shown, exported, area] as const,
        );
        expect(difference.mean).toBeLessThanOrEqual(LARGEST_MEAN);
      }
    });
  }
}

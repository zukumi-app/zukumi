import { expect, test } from '@playwright/test';
import { kinds, keysOf } from '../../../packages/model/src/index.ts';
import { openBench } from './open-page.ts';
import type { Look } from './page/drawing.ts';

/** Share of the pixels that may differ visibly. */
const ALLOWED = 0.005;

const looks: readonly Look[] = (['light', 'dark'] as const).flatMap((theme) =>
  (['flat', 'raised'] as const).flatMap((paper) =>
    [0.25, 1, 4].map((zoom) => ({ theme, paper, zoom })),
  ),
);

for (const kind of keysOf(kinds)) {
  test(`PER-10 AK5: with ${kind} drawn both ways should look the same`, async ({ page }) => {
    await openBench(page);

    const differences = await page.evaluate(
      async ([name, wanted]) => {
        const found = [];
        for (const look of wanted) {
          found.push({ look, ...(await window.surfaceBench.compare(name, look)) });
        }
        return found;
      },
      [kind, looks] as const,
    );

    expect(differences.filter(({ share }) => share > ALLOWED)).toEqual([]);
  });
}

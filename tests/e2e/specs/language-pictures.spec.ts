import { expect } from '@playwright/test';
import { test } from '../fixtures.ts';
import { test as realTest } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { openBoardView } from '../visual/board-views.ts';
import { looks } from '../visual/picture.ts';
import { openView } from '../visual/views.ts';

/** English, every other offered language and the artificial one, on a wide page or on a phone. */
const wide = looks.filter(({ name }) => ['light', 'german', 'longer'].includes(name));
const phone = looks.filter(({ name }) => ['phone', 'german-phone', 'longer-phone'].includes(name));

/** A single word that is missing in a table changes more than this. */
const strict = { maxDiffPixels: 50 };

for (const [view, shown] of [
  ['overview-few', wide],
  ['share', phone],
] as const) {
  for (const look of shown) {
    test(`SPR-06 AK2: with ${view} ${look.name} should look like the approved picture`, async ({
      quietPage,
      api,
    }) => {
      await openView(quietPage, api, view, look);

      await expect(quietPage).toHaveScreenshot(`${view}-${look.name}.png`, strict);
    });
  }
}

if (needsServer) {
  for (const look of wide) {
    realTest(
      `SPR-06 AK2: with board-selected ${look.name} should look like the approved picture`,
      async ({ signIn, baseURL }) => {
        const page = await openBoardView(await signIn('mira'), baseURL, 'board-selected', look);

        await expect(page).toHaveScreenshot(`board-selected-${look.name}.png`, strict);
      },
    );
  }
}

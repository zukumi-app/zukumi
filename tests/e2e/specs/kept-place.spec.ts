import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { team, type MockApi } from '../mock-api.ts';
import { answerTeams, listIn, many } from '../support/many-boards.ts';

const scrolled = (page: Page): Promise<number> => page.evaluate(() => globalThis.scrollY);

async function topOf(entry: Locator): Promise<number> {
  const box = await entry.boundingBox();
  if (box === null) throw new Error('The entry is not shown');
  return box.y;
}

/** The server no longer lists what is in the trash. */
function answerTrash(api: MockApi): void {
  const gone = new Set<string>();
  answerTeams(api, [team]).on('POST /api/boards/*/trash', ({ url }) => {
    gone.add(url.pathname.split('/').at(-2) ?? '');
    api.boards(...many.filter(({ id }) => !gone.has(String(id))));
    return { status: 204 };
  });
}

for (const overviewLayout of ['tiles', 'list'] as const) {
  test(`BRD-05 AK1: with a board far down put in the trash, shown as ${overviewLayout}, should stay there and go on with the next`, async ({
    quietPage,
    api,
  }) => {
    answerTrash(api);
    api.prefers({ overviewLayout });
    await quietPage.goto('/');
    const list = listIn(quietPage);
    await list.getByRole('button', { name: 'More actions for Board 25' }).click();
    const before = await scrolled(quietPage);

    await quietPage.getByRole('menuitem', { name: 'Move to trash' }).click();

    await expect(list.getByRole('link', { name: 'Board 25', exact: true })).toHaveCount(0);
    await expect(list.getByRole('link', { name: 'Board 26', exact: true })).toBeFocused();
    expect(before).toBeGreaterThan(0);
    expect(await scrolled(quietPage)).toBe(before);
  });

  test(`BRD-04 AK4: with boards far down put in the trash together, shown as ${overviewLayout}, should stay there and go on beside them`, async ({
    quietPage,
    api,
  }) => {
    answerTrash(api);
    api.prefers({ overviewLayout });
    await quietPage.goto('/');
    const list = listIn(quietPage);
    await list.getByRole('button', { name: 'Select', exact: true }).click();
    await list.getByRole('checkbox', { name: 'Board 20' }).click();
    await list.getByRole('checkbox', { name: 'Board 21' }).click();
    const neighbour = list.getByText('Board 19', { exact: true });
    const before = await topOf(neighbour);

    await quietPage.getByRole('button', { name: 'Move to trash' }).click();

    await expect(quietPage.getByText('2 boards are in the trash.')).toBeVisible();
    await expect(list.getByRole('link', { name: 'Board 22', exact: true })).toBeFocused();
    expect(await scrolled(quietPage)).toBeGreaterThan(0);
    // Without its checkbox an entry is a little higher or lower, but never by half a row.
    expect(Math.abs((await topOf(neighbour)) - before)).toBeLessThan(28);
  });
}

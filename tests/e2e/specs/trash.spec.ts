import { expect, type Page } from '@playwright/test';
import { expectAccessible, overflow, test } from '../fixtures.ts';
import { board, detailsOf, personalPlace, persons, problem, type MockApi } from '../mock-api.ts';
import { chooseView } from '../support/many-boards.ts';

const trashed = {
  id: board(1)['id'],
  name: 'Tool wall',
  place: personalPlace(persons.mira),
  trashedAt: '2026-12-20T10:00:00.000Z',
  deletionAt: '2027-01-19T10:00:00.000Z',
  isErasing: false,
};

test('BRD-04: with the star should keep a board as a favourite', async ({ quietPage, api }) => {
  api.boards(board(1), board(2)).on('PUT /api/boards/*/favorite', () => {
    api.boards(board(1), board(2, { isFavorite: true }));
    return { status: 204 };
  });
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Add Board 2 to favourites' }).click();

  await quietPage.getByRole('button', { name: 'Favourites', exact: true }).click();
  const favorites = quietPage.getByRole('region', { name: 'Favourites' });
  await expect(favorites.getByRole('link', { name: 'Board 2' })).toBeVisible();
  await expect(
    favorites.getByRole('button', { name: 'Add Board 2 to favourites', pressed: true }),
  ).toBeVisible();
});

test('BRD-04 AK1: with "Duplicate" should ask for the name and leave votes out', async ({
  quietPage,
  api,
}) => {
  const copy = board(3, { name: 'Copy of Board 1' });
  api.boards(board(1)).on('POST /api/boards/*/copies', () => ({
    status: 201,
    body: detailsOf(copy),
  }));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'More actions for Board 1' }).click();
  await quietPage.getByRole('menuitem', { name: 'Duplicate' }).click();

  await quietPage.getByRole('button', { name: 'Create copy' }).click();

  await expect(quietPage.getByText('“Copy of Board 1” is ready.')).toBeVisible();
  expect(api.requests.find(({ path }) => path.endsWith('/copies'))?.body).toEqual({
    name: 'Copy of Board 1',
    withVoteResults: false,
  });
});

test('BRD-04: with a copy that takes a while should let the person go on and say when it is ready', async ({
  quietPage,
  api,
}) => {
  const { promise: isReady, resolve: finish } = Promise.withResolvers<undefined>();
  api.boards(board(1)).on('POST /api/boards/*/copies', () => ({
    status: 201,
    body: detailsOf(board(3, { name: 'Copy of Board 1' })),
  }));
  await quietPage.route('**/api/boards/*/copies', async (route) => {
    await isReady;
    await route.fallback();
  });
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'More actions for Board 1' }).click();
  await quietPage.getByRole('menuitem', { name: 'Duplicate' }).click();

  await quietPage.getByRole('button', { name: 'Create copy' }).click();

  await expect(quietPage.getByRole('dialog')).toHaveCount(0);
  await expect(quietPage.getByText('Creating the copy …')).toBeVisible();
  await quietPage.getByRole('button', { name: 'More actions for Board 1' }).click();
  await expect(quietPage.getByRole('menuitem', { name: 'Rename' })).toBeVisible();
  finish(undefined);
  await expect(quietPage.getByText('“Copy of Board 1” is ready.')).toBeVisible();
  await expect(quietPage.getByText('Creating the copy …')).toHaveCount(0);
});

test('BRD-04: with a copy that fails should keep the chosen name for another attempt', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1)).on('POST /api/boards/*/copies', () => problem(503, 'unavailable'));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'More actions for Board 1' }).click();
  await quietPage.getByRole('menuitem', { name: 'Duplicate' }).click();
  await quietPage.getByRole('dialog').getByRole('textbox').fill('Spring plan');
  await quietPage.getByRole('button', { name: 'Create copy' }).click();
  await expect(quietPage.getByText('Zukumi is not available')).toBeVisible();
  api.on('POST /api/boards/*/copies', () => ({
    status: 201,
    body: detailsOf(board(3, { name: 'Spring plan' })),
  }));

  await quietPage.getByRole('button', { name: 'Try again' }).click();

  await expect(quietPage.getByText('“Spring plan” is ready.')).toBeVisible();
  const copies = api.requests.filter(({ path }) => path.endsWith('/copies'));
  expect(copies.map(({ body }) => body['name'])).toEqual(['Spring plan', 'Spring plan']);
});

test('WRK-07 AK5: with the results wanted should ask for a copy that has them', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1)).on('POST /api/boards/*/copies', () => ({
    status: 201,
    body: detailsOf(board(3, { name: 'Copy of Board 1' })),
  }));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'More actions for Board 1' }).click();
  await quietPage.getByRole('menuitem', { name: 'Duplicate' }).click();
  const results = quietPage.getByRole('switch', { name: 'Include vote results' });
  await expect(results).not.toBeChecked();
  await results.click();

  await quietPage.getByRole('button', { name: 'Create copy' }).click();

  await expect(quietPage.getByText('“Copy of Board 1” is ready.')).toBeVisible();
  expect(api.requests.find(({ path }) => path.endsWith('/copies'))?.body).toMatchObject({
    withVoteResults: true,
  });
});

test('BRD-01: with "Rename" should change the name without opening the board', async ({
  quietPage,
  api,
}) => {
  const before = detailsOf(board(1));
  api
    .boards(board(1))
    .on('GET /api/boards/*', () => ({ body: before }))
    .on('PATCH /api/boards/*', () => ({ body: { ...before, name: 'Tool wall' } }));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'More actions for Board 1' }).click();
  await quietPage.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(quietPage.getByRole('textbox', { name: 'Name of the board' })).toBeFocused();
  await quietPage.keyboard.type('Tool wall');

  await quietPage.keyboard.press('Enter');

  await expect(quietPage.getByRole('dialog')).toHaveCount(0);
  await expect(quietPage.getByRole('link', { name: 'Tool wall' })).toBeVisible();
  // The new name shows before it is saved.
  await expect
    .poll(() => api.requests.find(({ method }) => method === 'PATCH')?.body)
    .toEqual({ name: 'Tool wall' });
});

test('BRD-05 AK1: with a board in the trash should offer to undo it', async ({
  quietPage,
  api,
}) => {
  api
    .boards(board(1), board(2))
    .on('POST /api/boards/*/trash', () => ({ status: 204 }))
    .on('DELETE /api/boards/*/trash', () => ({ status: 204 }));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'More actions for Board 2' }).click();
  await quietPage.getByRole('menuitem', { name: 'Move to trash' }).click();
  await expect(quietPage.getByRole('link', { name: 'Board 2' })).toHaveCount(0);

  await quietPage.getByRole('button', { name: 'Undo' }).click();

  await expect(quietPage.getByRole('link', { name: 'Board 2' })).toBeVisible();
});

test('BRD-05: with less than full access should not offer the trash', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1, { place: personalPlace(persons.jonas), right: 'edit' }));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'More actions for Board 1' }).click();

  await expect(quietPage.getByRole('menuitem')).toHaveText(['Rename', 'Duplicate']);
});

test('BRD-01: with the right to view or comment only should not offer to rename', async ({
  quietPage,
  api,
}) => {
  const place = personalPlace(persons.jonas);
  api.boards(board(1, { place, right: 'view' }), board(2, { place, right: 'comment' }));
  await quietPage.goto('/');

  for (const name of ['Board 1', 'Board 2']) {
    await quietPage.getByRole('button', { name: `More actions for ${name}` }).click();
    await expect(quietPage.getByRole('menuitem')).toHaveText(['Duplicate']);
    await quietPage.keyboard.press('Escape');
  }
});

test('BRD-01: with a filter chosen should still have it after a reload', async ({
  quietPage,
  api,
}) => {
  const own = Array.from({ length: 12 }, (_, index) => board(index));
  api.boards(...own, board(20, { place: personalPlace(persons.jonas), name: 'From Jonas' }));
  await quietPage.goto('/');

  await chooseView(quietPage, 'Shared with me');
  await expect(quietPage).toHaveURL(/show=shared/);
  await quietPage.reload();

  const shared = quietPage.getByRole('region', { name: 'Shared with me' });
  await expect(shared.getByRole('listitem')).toHaveCount(1);
  await expect(shared).toContainText('From Jonas');
});

test('BRD-05 AK3: with a final deletion should name the board and ask first', async ({
  quietPage,
  api,
}) => {
  api
    .on('GET /api/trash', () => ({ body: { items: [trashed], next: null } }))
    .on('POST /api/boards/*/erase', () => ({ status: 202 }));
  await quietPage.goto('/trash');
  await quietPage.getByRole('button', { name: 'Delete for good' }).click();
  await expect(quietPage.getByRole('group', { name: /Tool wall.*for good/ })).toBeVisible();

  await quietPage.getByRole('button', { name: 'Delete board for good' }).click();

  await expect(quietPage.getByText('Being deleted for good')).toBeVisible();
  expect(api.requests.find(({ path }) => path.endsWith('/erase'))?.body).toEqual({
    name: 'Tool wall',
    trashedAt: trashed.trashedAt,
  });
});

test('BRD-05 AK3: with a board thrown away again since should delete nothing and ask anew', async ({
  quietPage,
  api,
}) => {
  const lists = [trashed, { ...trashed, name: 'Tool wall, continued' }];
  api
    .on('GET /api/trash', () => ({ body: { items: [lists.shift()], next: null } }))
    .on('POST /api/boards/*/erase', () => problem(412, 'version_mismatch'));
  await quietPage.goto('/trash');
  await quietPage.getByRole('button', { name: 'Delete for good' }).click();

  await quietPage.getByRole('button', { name: 'Delete board for good' }).click();

  await expect(quietPage.getByRole('heading', { name: 'Tool wall, continued' })).toBeVisible();
  await expect(quietPage.getByText('Someone has changed the board')).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Delete board for good' })).toHaveCount(0);
});

test('BRD-05 AK1: with a refused restore should keep the board in the trash', async ({
  quietPage,
  api,
}) => {
  api
    .on('GET /api/trash', () => ({ body: { items: [trashed], next: null } }))
    .on('DELETE /api/boards/*/trash', () => problem(503, 'unavailable'));
  await quietPage.goto('/trash');

  await quietPage.getByRole('button', { name: 'Restore' }).click();

  await expect(quietPage.getByText('Zukumi is not available')).toBeVisible();
  await expect(quietPage.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
});

/** Two boards in the trash. The server answers to the first one restored only when the test allows it. */
async function openSlowTrash(page: Page, api: MockApi): Promise<() => void> {
  const items = [trashed, { ...trashed, id: board(2)['id'], name: 'Paint shop' }];
  api
    .on('GET /api/trash', () => ({ body: { items, next: null } }))
    .on('DELETE /api/boards/*/trash', () => ({ status: 204 }));
  const { promise: isAllowed, resolve: allow } = Promise.withResolvers<undefined>();
  await page.route('**/api/boards/*/trash', async (route) => {
    await isAllowed;
    await route.fallback();
  });
  await page.goto('/trash');
  return () => {
    allow(undefined);
  };
}

const lineOf = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });

test('BRD-05 AK1: with two boards restored in a row on a slow server should restore both', async ({
  quietPage,
  api,
}) => {
  const letGo = await openSlowTrash(quietPage, api);

  await lineOf(quietPage, 'Tool wall').getByRole('button', { name: 'Restore' }).click();
  await lineOf(quietPage, 'Paint shop').getByRole('button', { name: 'Restore' }).click();
  letGo();

  await expect(quietPage.getByText('The trash is empty.')).toBeVisible();
  await expect(quietPage.getByRole('heading', { level: 1 })).toBeFocused();
  const restored = api.requests.filter(({ method }) => method === 'DELETE');
  expect(restored.map(({ path }) => path.split('/').at(-2))).toEqual([
    board(1)['id'],
    board(2)['id'],
  ]);
});

test('BRD-05 AK3: with a question open while another board is restored should stay there', async ({
  quietPage,
  api,
}) => {
  const letGo = await openSlowTrash(quietPage, api);
  const restore = lineOf(quietPage, 'Tool wall').getByRole('button', { name: 'Restore' });
  await restore.click();
  await expect(restore).toBeDisabled();
  await lineOf(quietPage, 'Paint shop').getByRole('button', { name: 'Delete for good' }).click();

  letGo();

  await expect(lineOf(quietPage, 'Tool wall')).toHaveCount(0);
  await expect(quietPage.getByRole('button', { name: 'Cancel' })).toBeFocused();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`BAR-08 AK1: with the trash on a narrow ${colorScheme} page should have no violation`, async ({
    quietPage,
    api,
  }) => {
    api.on('GET /api/trash', () => ({ body: { items: [trashed], next: null } }));
    await quietPage.emulateMedia({ colorScheme });
    await quietPage.setViewportSize({ width: 390, height: 844 });
    await quietPage.goto('/trash');

    await quietPage.getByRole('button', { name: 'Delete for good' }).click();

    await expectAccessible(quietPage);
    expect(await overflow(quietPage)).toBe(0);
  });
}

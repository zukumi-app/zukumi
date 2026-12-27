import { expect } from '@playwright/test';
import { expectAccessible, overflow, selectOption, test } from '../fixtures.ts';
import { board, detailsOf, personalPlace, persons, problem } from '../mock-api.ts';

const trashed = {
  id: board(1).id,
  name: 'Tool wall',
  place: personalPlace(persons.mira),
  trashedAt: '2026-12-20T10:00:00.000Z',
  deletionAt: '2027-01-19T10:00:00.000Z',
  isErasing: false,
};

test('BRD-04: with the star should keep a board as a favourite', async ({ quietPage, api }) => {
  api.boards(board(1), board(2)).on('PUT /api/boards/*/favorite', () => ({ status: 204 }));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Add Board 2 to favourites' }).click();

  const favorites = quietPage.getByRole('region', { name: 'Favourites' });
  await expect(favorites.getByRole('link', { name: 'Board 2' })).toBeVisible();
  await expect(favorites.getByRole('button', { pressed: true })).toBeVisible();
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

  await selectOption(quietPage, 'Show', 'Shared with me');
  await quietPage.reload();

  const all = quietPage.getByRole('region', { name: 'All boards' });
  await expect(all.getByRole('listitem')).toHaveCount(1);
  await expect(all).toContainText('From Jonas');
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
  });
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

  await expect(quietPage.getByText('not available right now')).toBeVisible();
  await expect(quietPage.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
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

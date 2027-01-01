import { expect } from '@playwright/test';
import { selectOption, test } from '../fixtures.ts';
import { board, detailsOf, problem, team } from '../mock-api.ts';
import {
  aylin,
  others,
  answerTeams,
  placesIn,
  listIn,
  viewButton,
  bodiesOf,
  idsIn,
  many,
  pickTwo,
  answerMoves,
} from '../support/many-boards.ts';

test('BRD-04 AK3: with a board the person may not move should name it and leave it where it is', async ({
  quietPage,
  api,
}) => {
  answerMoves(api).on('POST /api/boards/place/preview', ({ body }) => ({
    body: {
      previews: idsIn(body['boards']).map((id, index) => ({
        board: id,
        preview:
          index === 0
            ? null
            : { memberDefault: 'edit', gain: [], lose: [], gainCount: 0, loseCount: 0 },
      })),
    },
  }));
  await quietPage.goto('/');
  await pickTwo(quietPage);
  await quietPage.getByRole('button', { name: 'Move', exact: true }).click();
  await selectOption(quietPage, 'Place', 'Garden');
  const dialog = quietPage.getByRole('dialog');
  await expect(dialog).toContainText(/not have permission to move 1 board there.*Cash plan 1/);

  await dialog.getByRole('button', { name: 'Move 1 board' }).click();

  await expect(quietPage.getByText('1 board moved.')).toBeVisible();
  await expect(quietPage.getByRole('checkbox', { name: 'Cash plan 1' })).toBeChecked();
  await expect(quietPage.getByRole('checkbox', { name: 'Cash plan 2' })).not.toBeChecked();
});

test('BRD-04 AK5: with one of two moves refused should keep only this board picked', async ({
  quietPage,
  api,
}) => {
  let moves = 0;
  answerMoves(api).on('PUT /api/boards/*/place', () => {
    moves += 1;
    return moves === 1 ? problem(403, 'forbidden') : { body: detailsOf(board(2)) };
  });
  await quietPage.goto('/');
  await pickTwo(quietPage);
  await quietPage.getByRole('button', { name: 'Move', exact: true }).click();
  await selectOption(quietPage, 'Place', 'Garden');

  await quietPage.getByRole('dialog').getByRole('button', { name: 'Move 2 boards' }).click();

  await expect(
    quietPage.getByText('1 of 2 boards moved. The others are still selected.'),
  ).toBeVisible();
  await expect(quietPage.getByRole('checkbox', { name: 'Cash plan 1' })).toBeChecked();
  await expect(quietPage.getByRole('checkbox', { name: 'Cash plan 2' })).not.toBeChecked();
});

test('BRD-04 AK4: with several boards moved to the trash should bring all of them back', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team])
    .on('POST /api/boards/*/trash', () => ({ status: 204 }))
    .on('DELETE /api/boards/*/trash', () => ({ status: 204 }));
  await quietPage.goto('/');
  await pickTwo(quietPage);
  await quietPage.getByRole('button', { name: 'Move to trash' }).click();
  await expect(quietPage.getByText('2 boards in the trash.')).toBeVisible();

  await quietPage.getByRole('button', { name: 'Undo' }).click();

  await expect.poll(() => bodiesOf(api, 'DELETE', '/trash').length).toBe(2);
  expect(bodiesOf(api, 'POST', '/trash')).toHaveLength(2);
});

test('BRD-04 AK4: with a slow server should show how far the boards are and take no second click', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team]).on('POST /api/boards/*/trash', () => ({ status: 204 }));
  const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
  await quietPage.route('**/api/boards/*/trash', async (route) => {
    await isWanted;
    await route.fallback();
  });
  await quietPage.goto('/');
  await pickTwo(quietPage);
  const trash = quietPage.getByRole('button', { name: 'Move to trash' });

  await trash.click();

  const bar = quietPage.getByRole('group', { name: 'Selected boards' });
  await expect(bar.getByRole('status')).toHaveText('Working on 2 boards');
  await expect(bar).toContainText('0 of 2');
  await expect(trash).toHaveAttribute('aria-disabled', 'true');
  await trash.click({ force: true });
  letCome(undefined);
  await expect(quietPage.getByText('2 boards in the trash.')).toBeVisible();
  expect(bodiesOf(api, 'POST', '/trash')).toHaveLength(2);
});

test('BRD-04 AK5: with the connection gone after the first board should stop, say why and keep the rest', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team]).on('POST /api/boards/*/trash', () => ({ status: 204 }));
  let asked = 0;
  await quietPage.route('**/api/boards/*/trash', async (route) => {
    asked += 1;
    // The server no longer lists the one that is in the trash.
    api.boards(...many.slice(1));
    if (asked > 1) await route.abort();
    else await route.fallback();
  });
  await quietPage.goto('/');
  await pickTwo(quietPage);
  await listIn(quietPage).getByRole('checkbox', { name: 'Cash plan 3' }).click();

  await quietPage.getByRole('button', { name: 'Move to trash' }).click();

  await expect(quietPage.getByText('1 of 3 boards in the trash. No connection')).toBeVisible();
  await expect(quietPage.getByRole('checkbox', { name: 'Cash plan 1' })).toHaveCount(0);
  await expect(quietPage.getByRole('checkbox', { name: 'Cash plan 2' })).toBeChecked();
  await expect(quietPage.getByRole('checkbox', { name: 'Cash plan 3' })).toBeChecked();
  expect(asked).toBe(2);
});

test('ZUG-08 AK1: with a board dropped on another team beside the boards should ask before access changes', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize({ width: 1280, height: 1000 });
  answerTeams(api, [team, ...others]).on('POST /api/boards/*/place/preview', () => ({
    body: { gain: [aylin], lose: [], gainCount: 1, loseCount: 0, memberDefault: 'edit' },
  }));
  await quietPage.goto('/?text=cash');

  await quietPage
    .getByRole('link', { name: 'Cash plan 1' })
    .dragTo(placesIn(quietPage).getByRole('link', { name: 'Garden' }));

  await expect(quietPage.getByRole('dialog')).toContainText('1 person gains access: Aylin Torun');
  expect(bodiesOf(api, 'PUT', '/place')).toHaveLength(0);
});

test('BRD-10 AK6, BRD-04 AK3: with the keyboard only should pick a board and choose where to move it', async ({
  quietPage,
  api,
}) => {
  answerMoves(api);
  await quietPage.goto('/?text=cash');
  const found = quietPage.getByRole('region', { name: 'Boards with “cash”' });
  await found.getByRole('button', { name: 'View', exact: true }).focus();
  await quietPage.keyboard.press('Enter');
  await expect(quietPage.getByRole('menu', { name: 'View' })).toBeVisible();
  await quietPage.keyboard.press('End');
  await quietPage.keyboard.press('Enter');
  await expect(quietPage.getByRole('group', { name: 'Selected boards' })).toBeVisible();
  await expect(viewButton(quietPage)).toBeFocused();
  // The search in all contents comes first.
  await quietPage.keyboard.press('Tab');
  await quietPage.keyboard.press('Tab');
  await expect(quietPage.getByRole('checkbox', { name: 'Cash plan 1' })).toBeFocused();
  await quietPage.keyboard.press('Space');
  await expect(quietPage.getByRole('group', { name: 'Selected boards' })).toContainText(
    '1 selected',
  );
  await quietPage.getByRole('button', { name: 'Move', exact: true }).focus();

  await quietPage.keyboard.press('Enter');

  await expect(quietPage.getByRole('dialog', { name: 'Move 1 board' })).toBeVisible();
});

test('BRD-04 AK3: with picking ended should lead the focus back to where it began', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team]);
  await quietPage.goto('/');
  await pickTwo(quietPage);

  await quietPage.getByRole('button', { name: 'Done selecting' }).click();

  await expect(viewButton(quietPage)).toBeFocused();
  await expect(quietPage.getByRole('checkbox')).toHaveCount(0);
});

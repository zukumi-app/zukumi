import { expect, type Page } from '@playwright/test';
import {
  chooseWithin,
  clickObject,
  inBoardMenu,
  objectOn,
  openBoardPage,
  settledCenterOf,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, giveRight, idOf, openPage, test } from '../real-server.ts';
import { answerOf } from '../answers.ts';
import { isRecord, listOf } from '../../../scripts/json.ts';

const list = (page: Page) => page.getByRole('complementary', { name: 'Versions' });

test('SVE-03 AK2, AK3: with a version brought back should show what was changed since', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Versions'));
  await writeNotes(page, 'Wood', 'Glue');
  await expect(objectOn(page, 'Note, Straw: Glue')).toBeVisible();
  await (await inBoardMenu(page, 'Versions', { within: 'Versions and history' })).click();
  await list(page).getByRole('textbox', { name: 'Name of the version' }).fill('Both');
  await list(page).getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText('Version “Both” saved.')).toBeVisible();
  await clickObject(page, 'Note, Straw: Glue');
  await page.keyboard.press('Delete');
  await expect(objectOn(page, 'Note, Straw: Glue')).toHaveCount(0);
  await list(page).getByRole('button', { name: /^Both/ }).click();
  const view = page.getByRole('dialog', { name: /^Version from/ });
  await expect(view.getByText('You are looking at an earlier version.')).toBeVisible();
  await expect(view.getByRole('group', { name: 'Note, Straw: Glue' })).toBeVisible();
  await expectAccessible(page);

  await view.getByRole('button', { name: 'Restore this version' }).click();

  await expect(view).toHaveCount(0);
  await expect(objectOn(page, 'Note, Straw: Glue')).toBeVisible();
  await expect(
    list(page).getByRole('button', { name: /^Before an earlier version was restored/ }),
  ).toBeVisible();
});

test('SVE-03 AK2: with a version copied to a new board should let the person stay and leave the first one as it is', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Source');
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'Wood', 'Glue');
  await (await inBoardMenu(page, 'Versions', { within: 'Versions and history' })).click();
  await list(page).getByRole('textbox', { name: 'Name of the version' }).fill('Both');
  await list(page).getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText('Version “Both” saved.')).toBeVisible();
  await clickObject(page, 'Note, Straw: Glue');
  await page.keyboard.press('Delete');
  await expect(objectOn(page, 'Note, Straw: Glue')).toHaveCount(0);
  await list(page).getByRole('button', { name: /^Both/ }).click();

  await page.getByRole('button', { name: 'Copy to a new board' }).click();

  await expect(page.getByText(/^“Source, .*” is ready\.$/)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(board));
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page).not.toHaveURL(new RegExp(board));
  await expect(page.getByRole('banner').getByText(/^Source, /)).toBeVisible();
  await expect(objectOn(page, 'Note, Straw: Glue')).toBeVisible();
  await page.goto(`/boards/${board}`);
  await expect(objectOn(page, 'Note, Straw: Wood')).toBeVisible();
  await expect(objectOn(page, 'Note, Straw: Glue')).toHaveCount(0);
});

test('SVE-04 AK1, AK2: with one note of a step brought back from the list should bring the whole step to its place', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Deleted'));
  await writeNotes(page, 'Till', 'Wood', 'Glue');
  const stays = objectOn(page, 'Note, Straw: Till');
  const notes = [objectOn(page, 'Note, Straw: Wood'), objectOn(page, 'Note, Straw: Glue')];
  // The view may move aside for the panel, so places count from the note that stays.
  const places = async () => {
    const { x, y } = await settledCenterOf(stays);
    const centers = await Promise.all(notes.map(settledCenterOf));
    return centers.map((center) => [Math.round(center.x - x), Math.round(center.y - y)]);
  };
  const before = await places();
  await clickObject(page, 'Note, Straw: Wood');
  await objectOn(page, 'Note, Straw: Glue').click({ force: true, modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  await expect(objectOn(page, /^Note, Straw/)).toHaveCount(1);
  await (await inBoardMenu(page, 'Deleted objects', { within: 'Versions and history' })).click();
  const panel = page.getByRole('complementary', { name: 'Deleted objects' });
  await expect(panel).toContainText('Deleted objects can be brought back within 30 days.');
  const step = panel.getByRole('listitem');
  await expect(step).toHaveCount(1);
  await expect(step).toContainText(/2 objects\s*\S+/);
  await expect(step.locator('svg').first()).toBeVisible();

  await step.getByRole('button', { name: 'Bring back' }).click();

  for (const note of notes) await expect(note).toBeVisible();
  // The same distances also say that nothing was enlarged. The view may move between two of the notes.
  await expect.poll(places).toEqual(before);
});

test('SVE-04 AK1: with a shorter time decided by the organization should name it and when each step was deleted', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Short memory'));
  await writeNotes(page, 'Wood');
  await clickObject(page, 'Note, Straw: Wood');
  await page.keyboard.press('Delete');
  await expect(objectOn(page, /^Note, Straw/)).toHaveCount(0);
  // The settings count for everybody, so only this answer says something else.
  await page.route('**/api/boards/*/deleted', async (route) => {
    const response = await route.fetch();
    const { items, ...rest } = await answerOf(response, isRecord);
    if (!listOf(isRecord)(items)) throw new Error('There is no list of steps');
    const earlier = items.map((step) => ({ ...step, at: '2026-12-20T12:00:00.000Z' }));
    await route.fulfill({ response, json: { ...rest, items: earlier, keptDays: 7 } });
  });

  await (await inBoardMenu(page, 'Deleted objects', { within: 'Versions and history' })).click();

  const panel = page.getByRole('complementary', { name: 'Deleted objects' });
  await expect(panel).toContainText('Deleted objects can be brought back within 7 days.');
  await expect(panel.getByRole('listitem')).toHaveText(/1 object\s*20 Dec 2026\D+\d\d:00/);
});

test('SVE-04 AK4: with objects to be deleted for good should first say that backups keep them for a while', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'For good'));
  await writeNotes(page, 'Wood');
  await clickObject(page, 'Note, Straw: Wood');
  await page.keyboard.press('Delete');
  await expect(objectOn(page, /^Note, Straw/)).toHaveCount(0);
  await (await inBoardMenu(page, 'Deleted objects', { within: 'Versions and history' })).click();
  const step = page.getByRole('complementary', { name: 'Deleted objects' }).getByRole('listitem');

  await step.getByRole('button', { name: 'Delete for good …' }).click();

  const warning = step.getByRole('alert');
  await expect(warning).toContainText('removes the objects from all versions');
  await expect(warning).toContainText('cannot be undone');
  await expect(warning).toContainText('Backups keep them until they expire.');
  await expect(warning.getByRole('button', { name: 'Delete for good', exact: true })).toBeVisible();
  await expect(warning.getByRole('button', { name: 'Cancel' })).toBeVisible();
});

test('SVE-04 AK1: with deleted objects that only a picture shows should tell their words with every button', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'In words'));
  await writeNotes(page, 'Wood', 'Glue');
  for (const [left, name] of [
    [1, 'Note, Straw: Glue'],
    [0, 'Note, Straw: Wood'],
  ] as const) {
    await clickObject(page, name);
    await page.keyboard.press('Delete');
    await expect(objectOn(page, /^Note, Straw/)).toHaveCount(left);
  }
  await (await inBoardMenu(page, 'Deleted objects', { within: 'Versions and history' })).click();
  const steps = page.getByRole('complementary', { name: 'Deleted objects' }).getByRole('listitem');
  // The latest comes first.
  const [step, earlier] = [steps.first(), steps.last()];
  const asking = step.getByRole('button', { name: 'Delete for good …' });

  await expect(step.getByRole('button', { name: 'Bring back' })).toHaveAccessibleDescription(
    /1 object.*Wood$/,
  );
  await expect(asking).toHaveAccessibleDescription(/1 object.*Wood$/);
  await expect(earlier.getByRole('button', { name: 'Bring back' })).toHaveAccessibleDescription(
    /1 object.*Glue$/,
  );
  await asking.click();
  await expect(
    step.getByRole('button', { name: 'Delete for good', exact: true }),
  ).toHaveAccessibleDescription(/1 object.*Wood$/);
});

test('SVE-03: with a version to be deleted should ask first', async ({ signIn, baseURL }) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Unwanted'));
  await writeNotes(page, 'Wood');
  await (await inBoardMenu(page, 'Versions', { within: 'Versions and history' })).click();
  await list(page).getByRole('textbox', { name: 'Name of the version' }).fill('Both');
  await list(page).getByRole('button', { name: 'Save version' }).click();
  const version = list(page).getByRole('button', { name: /^Both/ });
  await expect(version).toBeVisible();
  const options = list(page).getByRole('button', { name: /^Options for “Both”/ });
  await options.click();

  await page.getByRole('menuitem', { name: 'Delete version …' }).click();

  await expect(list(page).getByRole('alert')).toContainText('Nobody can view or restore');
  // The menu hands the focus back a moment after it has closed.
  await expect(options).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(list(page).getByRole('alert')).toHaveCount(0);
  await expect(version).toBeVisible();
  await options.click();
  await page.getByRole('menuitem', { name: 'Delete version …' }).click();
  await list(page).getByRole('button', { name: 'Delete version', exact: true }).click();
  await expect(version).toHaveCount(0);
});

test('SVE-03 AK1: with everything replaced should keep the board as it was before', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Replaced'));
  await writeNotes(page, 'Till');
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.type('till');
  const search = page.getByRole('search');
  await search.getByRole('button', { name: 'Replace', exact: true }).click();
  await search.getByRole('textbox', { name: 'Replace with' }).fill('Desk');

  await search.getByRole('button', { name: 'Replace all (1)' }).click();

  await expect(objectOn(page, 'Note, Straw: Desk')).toBeVisible();
  await (await inBoardMenu(page, 'Versions', { within: 'Versions and history' })).click();
  await expect(list(page).getByRole('button', { name: /^Saved automatically/ })).toBeVisible();
});

test('SVE-03 AK1: with the contents cleared should keep the board as it was before', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Cleared'));
  await writeNotes(page, 'Till');
  await page.keyboard.press('ControlOrMeta+a');
  const bar = page.getByRole('toolbar', { name: 'Selected objects' });
  await bar.getByRole('button', { name: 'More', exact: true }).click();
  await chooseWithin(page, 'Edit', 'Clear contents …');
  const question = page.getByRole('dialog', { name: /^Clear the contents of/ });

  await question.getByRole('button', { name: 'Clear contents' }).click();

  await expect(objectOn(page, 'Note, Straw: Till')).toHaveCount(0);
  await (await inBoardMenu(page, 'Versions', { within: 'Versions and history' })).click();
  // The newest one comes first. An older one may show the board before the note was there.
  await list(page)
    .getByRole('button', { name: /^Saved automatically/ })
    .first()
    .click();
  const view = page.getByRole('dialog', { name: /^Version from/ });
  await expect(view.getByRole('group', { name: 'Note, Straw: Till' })).toBeVisible();
});

test('SVE-03 AK1: without the right to edit should not offer versions', async ({
  signIn,
  baseURL,
}) => {
  const [mira, emil] = [await signIn('mira'), await signIn('emil')];
  const board = await createBoard(mira, baseURL, 'Only looking');
  await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
  const page = await emil.newPage();
  await page.goto(`/boards/${board}`);

  const past = await inBoardMenu(page, 'History');

  await expect(past).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /version/i })).toHaveCount(0);
});

test('SVE-08 AK1, AK2: with the right to view should tell of the new name, but not who has access', async ({
  signIn,
  baseURL,
}) => {
  const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
  const board = await createBoard(mira, baseURL, 'Plans');
  await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
  const renamed = await mira.request.patch(`/api/boards/${board}`, {
    data: { name: 'Garden plans' },
    headers: { origin: baseURL ?? '', 'if-match': '"1"' },
  });
  expect(renamed.status()).toBe(200);
  // Without the right to edit there are no tools to wait for.
  const page = await openPage(emil, `/boards/${board}`);

  await (await inBoardMenu(page, 'History')).click();

  const history = page.getByRole('complementary', { name: 'Board history' });
  const entry = history.getByRole('listitem');
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText('New name: Garden plans');
  await expect(entry).toContainText('by Mira');
  await expectAccessible(page);
});

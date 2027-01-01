import { expect, type BrowserContext, type Page } from '@playwright/test';
import { inBoardMenu } from '../board-page.ts';
import { selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { expectMark } from '../team-mark.ts';
import { textIn } from '../answers.ts';

/** Creates a team with somebody as its owner and others as members. */
async function createTeam(
  owner: BrowserContext,
  baseURL: string | undefined,
  name: string,
  ...members: BrowserContext[]
): Promise<string> {
  const headers = { origin: baseURL ?? '' };
  const response = await owner.request.post('/api/teams', {
    data: { name, color: 'berry', sign: 'leaf' },
    headers,
  });
  expect(response.status()).toBe(201);
  const id = await textIn(response, 'id');
  for (const member of members) {
    const path = `/api/teams/${id}/members/${await idOf(member)}`;
    const added = await owner.request.put(path, { data: { role: 'member' }, headers });
    expect(added.status()).toBe(204);
  }
  return id;
}

async function moveToTeam(
  owner: BrowserContext,
  baseURL: string | undefined,
  board: string,
  team: string,
): Promise<void> {
  const response = await owner.request.put(`/api/boards/${board}/place`, {
    data: { type: 'team', team, project: null },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(200);
}

/** Others leave boards behind for the same people, so nothing may be called the same. */
const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`;

/** The overview with this board on top, where nothing moves while the rest of the list settles. */
async function openOverview(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
): Promise<Page> {
  const visit = await context.request.put(`/api/boards/${board}/visit`, {
    data: { view: { center: { x: 0, y: 0 }, zoom: 1 } },
    headers: { origin: baseURL ?? '' },
  });
  expect(visit.status()).toBe(204);
  return openPage(context, '/');
}

/** A button at the topmost card. A long list shows what was opened lately a second time below. */
const onCard = (page: Page, name: string) => page.getByRole('button', { name }).first();

if (needsServer) {
  test('ZUG-07 AK1, BRD-02 AK2: with a new team should create boards in its project', async ({
    signIn,
  }) => {
    const page = await openPage(await signIn('aylin'), '/');
    await page.getByRole('button', { name: 'New team' }).click();
    const form = page.getByRole('dialog', { name: 'Create team' });
    await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Repair corner');
    await form.getByRole('button', { name: 'Create team' }).click();
    await expect(page.getByRole('heading', { name: 'Repair corner', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'New project' }).click();
    await page.getByLabel('Name of the project').fill('Spring sale');
    await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/project=/);

    await page.getByRole('button', { name: 'New board' }).click();

    await expect(page).toHaveURL(/\/boards\//);
    await expect(page.getByRole('banner')).toContainText('Repair corner, Spring sale');
  });

  test('ZUG-07 AK2, BAR-06 AK2: with a board of a team should show its colour, sign and name at the top', async ({
    signIn,
    baseURL,
  }) => {
    const aylin = await signIn('aylin');
    const board = await createBoard(aylin, baseURL, 'Price list');
    const name = unique('Signs');
    await moveToTeam(aylin, baseURL, board, await createTeam(aylin, baseURL, name));

    const page = await openPage(aylin, `/boards/${board}`);

    await expectMark(page.getByRole('banner'), 'berry', 'leaf');
    await expect(page.getByRole('banner')).toContainText(name);
  });

  test('ZUG-09 AK2: with a personal board moved into a team should name who gains access, and give it', async ({
    signIn,
    baseURL,
  }) => {
    const [aylin, emil] = [await signIn('aylin'), await signIn('emil')];
    const [team, plan] = [unique('Movers'), unique('Travel plan')];
    await createTeam(aylin, baseURL, team, emil);
    const page = await openOverview(aylin, baseURL, await createBoard(aylin, baseURL, plan));
    await onCard(page, `More actions for ${plan}`).click();
    await page.getByRole('menuitem', { name: 'Move', exact: true }).click();
    await selectOption(page, 'Place', team);
    await expect(page.getByRole('dialog')).toContainText('Emil Brandstetter');

    await page.getByRole('button', { name: 'Move board' }).click();

    await expect(page.getByText(`“${plan}” was moved.`)).toBeVisible();
    const other = await openPage(emil, '/');
    await expect(other.getByRole('link', { name: plan })).toBeVisible();
  });

  test('BRD-08 AK1, BRD-04 AK2: with the open board moved into a team should name who gains access and show the new place', async ({
    signIn,
    baseURL,
  }) => {
    const [aylin, emil] = [await signIn('aylin'), await signIn('emil')];
    const team = unique('Movers');
    await createTeam(aylin, baseURL, team, emil);
    const page = await openPage(aylin, `/boards/${await createBoard(aylin, baseURL, 'Travel')}`);
    await (await inBoardMenu(page, 'Move to', { within: 'Board' })).click();
    await selectOption(page, 'Place', team);
    await expect(page.getByRole('dialog')).toContainText('Emil Brandstetter');

    await page.getByRole('button', { name: 'Move board' }).click();

    await expect(page.getByText('“Travel” was moved.')).toBeVisible();
    await expect(page.getByRole('banner')).toContainText(team);
  });

  test('BRD-04 AK2: with the teams still loading should open the dialog at once, and say while the board is moving', async ({
    signIn,
    baseURL,
  }) => {
    const aylin = await signIn('aylin');
    const team = unique('Movers');
    await createTeam(aylin, baseURL, team);
    const page = await openPage(aylin, `/boards/${await createBoard(aylin, baseURL, 'Travel')}`);
    const move = await inBoardMenu(page, 'Move to', { within: 'Board' });
    const [teams, place] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
    await page.route('**/api/teams', async (route) => {
      await teams.promise;
      await route.continue();
    });
    await page.route('**/api/boards/*/place', async (route) => {
      await place.promise;
      await route.continue();
    });

    await move.click();

    const dialog = page.getByRole('dialog', { name: 'Move “Travel”' });
    await expect(dialog.getByText('Loading teams …')).toBeVisible();
    teams.resolve(undefined);
    await expect(dialog.getByText('Loading teams …')).toHaveCount(0);
    await selectOption(page, 'Place', team);
    await page.getByRole('button', { name: 'Move board' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Moving “Travel” …')).toBeVisible();
    place.resolve(undefined);
    await expect(page.getByText('“Travel” was moved.')).toBeVisible();
  });

  test('ZUG-10 AK5: with a reason given should let the administration edit but take nothing along', async ({
    signIn,
    baseURL,
  }) => {
    const [aylin, jonas] = [await signIn('aylin'), await signIn('jonas')];
    const board = await createBoard(aylin, baseURL, 'Salaries');
    await moveToTeam(aylin, baseURL, board, await createTeam(aylin, baseURL, 'Closed circle'));
    const page = await openPage(jonas, `/boards/${board}`);
    await expect(page.getByText('You do not belong to this team.')).toBeVisible();
    await selectOption(page, 'Reason', 'The owner is absent');

    await page.getByRole('button', { name: 'Open board' }).click();

    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Share Salaries' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('You are visiting this board')).toBeVisible();
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Aylin Torun' })).toBeVisible();
    await expect(dialog.getByRole('combobox')).toHaveCount(0);
    await expect(dialog.getByRole('button')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(await inBoardMenu(page, 'Shortcuts')).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Export and files' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: /board file|template/ })).toHaveCount(0);
  });

  test('ZUG-12 AK3, ZUG-10 AK3: with "No access" for a member should close the board for them', async ({
    signIn,
    baseURL,
  }) => {
    const [aylin, emil] = [await signIn('aylin'), await signIn('emil')];
    const name = unique('Surprise party');
    const board = await createBoard(aylin, baseURL, name);
    await giveRight(aylin, { baseURL, board, person: await idOf(emil), right: 'edit' });
    await moveToTeam(aylin, baseURL, board, await createTeam(aylin, baseURL, 'Party', emil));
    const other = await openPage(emil, `/boards/${board}`);
    await expect(other.getByRole('toolbar', { name: 'Tools' })).toBeVisible({ timeout: 15_000 });
    const page = await openOverview(aylin, baseURL, board);
    await onCard(page, `Share ${name}`).click();

    await selectOption(page, 'Access for Emil Brandstetter', 'No access');

    await expect(page.getByText('Emil Brandstetter: No access.')).toBeVisible();
    await expect(other.getByRole('alertdialog')).toContainText('no longer have access');
  });

  test('ZUG-13 AK1, AK2: with access asked for should reach somebody who can give it', async ({
    signIn,
    baseURL,
  }) => {
    const [aylin, emil] = [await signIn('aylin'), await signIn('emil')];
    const name = unique('Recipes');
    const board = await createBoard(aylin, baseURL, name);
    const asking = await openPage(emil, `/boards/${board}`);
    await asking.getByRole('button', { name: 'Ask for access' }).click();
    await expect(asking.getByText('If the board exists')).toBeVisible();
    const page = await openOverview(aylin, baseURL, board);
    await onCard(page, `Share ${name}`).click();
    await expect(page.getByText('Emil Brandstetter asks for access.')).toBeVisible();

    await selectOption(page, 'Access for Emil Brandstetter', 'Can comment');

    await page.getByRole('button', { name: 'Allow', exact: true }).click();

    await expect(page.getByRole('combobox', { name: 'Access for Emil Brandstetter' })).toHaveText(
      'Can comment',
    );
    // Comes in without doing anything.
    await expect(asking.getByRole('banner').getByLabel('Name of the board')).toHaveCount(0);
    await expect(asking.getByRole('heading', { name })).toBeVisible({ timeout: 15_000 });
  });

  test('ZUG-13 AK2: with access given by somebody else meanwhile should say so and show what they have given', async ({
    signIn,
    baseURL,
  }) => {
    const [aylin, emil] = [await signIn('aylin'), await signIn('emil')];
    const name = unique('Recipes');
    const board = await createBoard(aylin, baseURL, name);
    const asked = await emil.request.post('/api/access-requests', {
      data: { board },
      headers: { origin: baseURL ?? '' },
    });
    expect(asked.status()).toBe(202);
    const page = await openOverview(aylin, baseURL, board);
    await onCard(page, `Share ${name}`).click();
    await expect(page.getByText('Emil Brandstetter asks for access.')).toBeVisible();
    await giveRight(aylin, { baseURL, board, person: await idOf(emil), right: 'comment' });

    await page.getByRole('button', { name: 'Allow', exact: true }).click();

    await expect(page.getByText('Somebody else has already answered this request.')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Access for Emil Brandstetter' })).toHaveText(
      'Can comment',
    );
  });

  test('VWC-02 AK1, VWC-01 AK2: with a setting changed should save it and record who did it', async ({
    signIn,
  }) => {
    const page = await openPage(await signIn('mira'), '/administration/settings');
    const days = page.getByLabel('Boards in the trash, in days');
    // Only a real change is recorded, and an earlier run may have left either of them.
    const chosen = (await days.inputValue()) === '29' ? '28' : '29';
    await days.fill(chosen);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Settings saved.')).toBeVisible();

    await page.getByRole('link', { name: 'Audit log' }).click();

    const entry = page.getByRole('listitem').filter({ hasText: 'Setting changed' }).first();
    await expect(entry).toContainText('Mira Sandhoff');
    await expect(entry).toContainText(`Boards in the trash, in days: ${chosen}`);
  });
}

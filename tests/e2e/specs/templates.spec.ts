import { expect, type Page } from '@playwright/test';
import { inBoardMenu, leaveFirstNote, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { phoneView } from '../support/narrow.ts';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Templates' });
const card = (page: Page, name: string) =>
  dialog(page).getByRole('listitem').getByRole('button', { name });
const useButton = (page: Page) => dialog(page).getByRole('button', { name: 'Use template' });
const objects = (page: Page) => page.locator('[data-area=canvas]').getByRole('group');

async function useTemplate(page: Page, name: string): Promise<void> {
  await card(page, name).first().click();
  await useButton(page).click();
}

async function openFromSearch(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Search for a command' }).fill('template');
  await page.keyboard.press('Enter');
  await expect(card(page, 'SWOT analysis')).toBeVisible();
}

if (needsServer) {
  test('BRD-06 AK1: with a template chosen in the overview should start a board named after it', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await openPage(mira, '/');
    await page.getByRole('button', { name: 'Start from a template' }).click();
    await expect(card(page, 'SWOT analysis')).toContainText('30 to 60 minutes');
    await expect(card(page, 'SWOT analysis')).toContainText('2 to 12 people');

    await useTemplate(page, 'SWOT analysis');

    await expect(page).toHaveURL(/\/boards\//);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('SWOT analysis');
    await expect(page.getByRole('group', { name: /Analysis/ }).first()).toBeAttached();
  });

  test('BRD-06 AK2: with a template on a used board should keep the notes and undo in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Templates'));
    await writeNotes(page, 'Stays here');
    await page.keyboard.press('Escape');
    await openFromSearch(page);
    await useTemplate(page, 'SWOT analysis');
    await expect(page.getByText('“SWOT analysis” is now on the board.')).toBeVisible();
    await expect.poll(() => objects(page).count()).toBeGreaterThan(5);

    await page.keyboard.press('ControlOrMeta+z');

    await expect(objects(page)).toHaveCount(1);
    await expect(objects(page)).toHaveAccessibleName(/Stays here/);
  });

  test('BRD-06 AK3: with a board saved as a template should offer it for the next board, until it is deleted', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Repair café'));
    await writeNotes(page, 'Bring tools');
    await page.keyboard.press('Escape');
    await (await inBoardMenu(page, 'Save as template', { within: 'Export and files' })).click();
    const saving = page.getByRole('dialog', { name: 'Save as template' });
    await saving.getByRole('textbox', { name: 'Name' }).fill('Repair evening');
    await expectAccessible(page);
    await saving.getByRole('button', { name: 'Save template' }).click();
    await expect(page.getByText('Template “Repair evening” saved.')).toBeVisible();
    await page.goto('/');
    await page.getByRole('button', { name: 'Start from a template' }).click();
    await dialog(page).getByRole('button', { name: 'Saved' }).click();
    await expect(card(page, 'Repair evening').first()).toContainText('Only you');

    await useTemplate(page, 'Repair evening');

    await expect(page).toHaveURL(/\/boards\//);
    await expect(page.getByRole('group', { name: /Bring tools/ })).toBeAttached();
    await page.goto('/');
    await page.getByRole('button', { name: 'Start from a template' }).click();
    await dialog(page)
      .getByRole('button', { name: 'Delete the template “Repair evening”' })
      .click();
    await dialog(page).getByRole('button', { name: 'Delete for good' }).click();
    await expect(card(page, 'Repair evening')).toHaveCount(0);
  });

  test('BRD-06 AK3: with a template that takes long to save should let the person go on, and try again after a failure', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Slow template'));
    await writeNotes(page, 'Bring tools');
    await page.keyboard.press('Escape');
    const { promise: isWanted, resolve: letFail } = Promise.withResolvers<undefined>();
    await page.route('**/api/own-templates', async (route) => {
      await isWanted;
      await route.abort();
    });
    await (await inBoardMenu(page, 'Save as template', { within: 'Export and files' })).click();
    const saving = page.getByRole('dialog', { name: 'Save as template' });
    const name = `Evening ${crypto.randomUUID().slice(0, 8)}`;
    await saving.getByRole('textbox', { name: 'Name' }).fill(name);

    await saving.getByRole('button', { name: 'Save template' }).click();

    await expect(saving).toHaveCount(0);
    await expect(page.getByText(`Saving the template “${name}” …`)).toBeVisible();
    letFail(undefined);
    await expect(page.getByText('No connection to the server.')).toBeVisible();
    await page.unroute('**/api/own-templates');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText(`Template “${name}” saved.`)).toBeVisible();
  });

  test('BRD-06 AK5: with somebody who may only edit should undo a template in one step', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const page = await openBoardPage(jonas, await createBoard(mira, baseURL, 'Templates', jonas));
    await writeNotes(page, 'Stays here');
    await page.keyboard.press('Escape');
    await openFromSearch(page);
    await useTemplate(page, 'SWOT analysis');
    await expect(page.getByText('“SWOT analysis” is now on the board.')).toBeVisible();
    await expect.poll(() => objects(page).count()).toBeGreaterThan(5);

    await page.keyboard.press('ControlOrMeta+z');

    await expect(objects(page)).toHaveCount(1);
  });

  test('BRD-06: with a category and a search should show only what fits', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Templates'));
    await leaveFirstNote(page);
    await openFromSearch(page);

    await dialog(page).getByRole('button', { name: 'Planning', exact: true }).click();
    await dialog(page).getByRole('searchbox').fill('taskboard');

    await expect(dialog(page).getByRole('listitem')).toHaveCount(1);
    await expect(card(page, 'Kanban for tasks')).toBeVisible();
  });

  test('BRD-06 AK1: with a template chosen should show all of it before it is used, and lead back to the same place', async ({
    signIn,
  }) => {
    const page = await openPage(await signIn('mira'), '/');
    const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
    await page.route('**/api/template-offers/*', async (route) => {
      await isWanted;
      await route.continue();
    });
    await page.getByRole('button', { name: 'Start from a template' }).click();
    await card(page, 'SWOT analysis').click();
    await expect(dialog(page).getByRole('heading', { name: 'SWOT analysis' })).toBeFocused();
    const picture = dialog(page).getByRole('region', { name: 'SWOT analysis' }).locator('svg');
    const small = await picture.getAttribute('viewBox');
    letCome(undefined);
    await expect(picture).not.toHaveAttribute('viewBox', small ?? '');

    await dialog(page).getByRole('button', { name: 'Back to all templates' }).click();

    await expect(card(page, 'SWOT analysis')).toBeFocused();
    await expect(useButton(page)).toHaveCount(0);
  });

  test('ZFL-02 AK4: with a template opened on a phone should begin at its first frame in a readable size', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await openPage(mira, '/');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Start from a template' }).click();

    await useTemplate(page, 'SWOT analysis');

    await expect(page.getByRole('group', { name: /Analysis/ }).first()).toBeInViewport();
    const zoom = phoneView(page);
    await expect
      .poll(async () => Number(/\d+/.exec((await zoom.getAttribute('aria-label')) ?? '')?.[0]))
      .toBeGreaterThanOrEqual(25);
  });

  test('BRD-03 AK1, AK2: with an empty board should offer templates until one is on it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Empty'));
    await page.setViewportSize({ width: 390, height: 844 });
    const offer = page.getByRole('button', { name: 'Choose a template' });
    await expect(offer).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Notes from a list' })).toBeInViewport({
      ratio: 1,
    });
    await offer.click();

    await useTemplate(page, 'SWOT analysis');

    await expect(page.getByText('“SWOT analysis” is now on the board.')).toBeVisible();
    await expect(offer).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Notes from a list' })).toHaveCount(0);
  });

  test('BRD-06 AK1: with a server that takes long should name the template that is being prepared', async ({
    signIn,
  }) => {
    const page = await openPage(await signIn('mira'), '/');
    const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
    await page.route('**/api/boards', async (route) => {
      if (route.request().method() === 'POST') await isWanted;
      await route.continue();
    });
    await page.getByRole('button', { name: 'Start from a template' }).click();

    await useTemplate(page, 'SWOT analysis');

    await expect(dialog(page).getByText('Preparing “SWOT analysis” …')).toBeVisible();
    letCome(undefined);
    await expect(page).toHaveURL(/\/boards\//);
  });

  test('BRD-06: with the saved templates missing should still offer the built-in ones and load the others again', async ({
    signIn,
  }) => {
    const page = await openPage(await signIn('mira'), '/');
    await page.route('**/api/own-templates*', (route) => route.abort());
    await page.getByRole('button', { name: 'Start from a template' }).click();
    await expect(card(page, 'SWOT analysis')).toBeEnabled();
    await expect(dialog(page).getByRole('alert')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Saved' }).click();
    await expect(dialog(page).getByText('Nobody has saved a template')).toHaveCount(0);
    await page.unroute('**/api/own-templates*');

    await dialog(page).getByRole('button', { name: 'Try again' }).click();

    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  });

  test('BRD-06: with the menu of the toolbar should offer templates as well', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Templates'));
    await leaveFirstNote(page);
    await page.getByRole('button', { name: 'Insert more' }).click();

    await page.getByRole('button', { name: 'Template', exact: true }).click();

    await expect(card(page, 'SWOT analysis')).toBeVisible();
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-08 AK1: with the templates at 390 px in the ${colorScheme} scheme should have no violation`, async ({
      signIn,
    }) => {
      const mira = await signIn('mira');
      const page = await openPage(mira, '/');
      await page.setViewportSize({ width: 390, height: 780 });
      await page.emulateMedia({ colorScheme });

      await page.getByRole('button', { name: 'Start from a template' }).click();

      await expect(card(page, 'Kanban for tasks')).toBeVisible();
      await expectAccessible(page);
      expect(await overflow(page)).toBe(0);
      await card(page, 'Kanban for tasks').click();
      await expect(useButton(page)).toBeInViewport({ ratio: 1 });
      await expectAccessible(page);
      expect(await overflow(page)).toBe(0);
    });
  }
}

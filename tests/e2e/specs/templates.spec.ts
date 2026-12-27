import { expect, type Page } from '@playwright/test';
import { inBoardMenu, leaveFirstNote, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Templates' });
const card = (page: Page, name: string) =>
  dialog(page).getByRole('listitem').getByRole('button', { name });
const objects = (page: Page) => page.locator('[data-area=canvas]').getByRole('group');

async function openFromSearch(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Search for a command' }).fill('template');
  await page.keyboard.press('Enter');
  await expect(card(page, 'Prepare a decision')).toBeVisible();
}

if (needsServer) {
  test('BRD-06 AK1: with a template chosen in the overview should start a board named after it', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await openPage(mira, '/');
    await page.getByRole('button', { name: 'Start from a template' }).click();
    await expect(card(page, 'Prepare a decision')).toContainText('30 to 60 minutes');
    await expect(card(page, 'Prepare a decision')).toContainText('2 to 10 people');

    await card(page, 'Prepare a decision').click();

    await expect(page).toHaveURL(/\/boards\//);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Prepare a decision');
    await expect(page.getByRole('group', { name: /Situation/ }).first()).toBeAttached();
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
    await card(page, 'Prepare a decision').click();
    await expect(page.getByText('Prepare a decision is on the board.')).toBeVisible();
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

    await card(page, 'Repair evening').first().click();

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

  test('BRD-06 AK5: with somebody who may only edit should undo a template in one step', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const page = await openBoardPage(jonas, await createBoard(mira, baseURL, 'Templates', jonas));
    await writeNotes(page, 'Stays here');
    await page.keyboard.press('Escape');
    await openFromSearch(page);
    await card(page, 'Prepare a decision').click();
    await expect(page.getByText('Prepare a decision is on the board.')).toBeVisible();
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
    await dialog(page).getByRole('searchbox').fill('quarter');

    await expect(dialog(page).getByRole('listitem')).toHaveCount(1);
    await expect(card(page, 'Quarterly plan')).toBeVisible();
  });

  test('ZFL-02 AK4: with a template opened on a phone should begin at its first frame in a readable size', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await openPage(mira, '/');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Start from a template' }).click();

    await card(page, 'Prepare a decision').click();

    await expect(page.getByRole('group', { name: /Situation/ }).first()).toBeInViewport();
    const zoom = page.getByRole('button', { name: /^Zoom/ });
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
    await expect(page.getByRole('button', { name: 'Insert a list' })).toBeInViewport({ ratio: 1 });
    await offer.click();

    await card(page, 'Prepare a decision').click();

    await expect(page.getByText('Prepare a decision is on the board.')).toBeVisible();
    await expect(offer).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Insert a list' })).toHaveCount(0);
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

    await expect(card(page, 'Prepare a decision')).toBeVisible();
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

      await expect(card(page, 'Quarterly plan')).toBeVisible();
      await expectAccessible(page);
      expect(await overflow(page)).toBe(0);
    });
  }
}

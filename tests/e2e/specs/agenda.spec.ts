import { expect, type Page } from '@playwright/test';
import { openBoardPage, tooSmall } from '../board-page.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const strip = (page: Page) => page.getByRole('region', { name: 'Workshop' });
const editor = (page: Page) => page.getByRole('dialog', { name: 'Agenda' });

async function openEditor(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await page.getByRole('button', { name: 'Prepare agenda' }).click();
}

/** Two steps: writing for three minutes, then a vote. */
async function prepare(page: Page): Promise<void> {
  await openEditor(page);
  await editor(page).getByRole('button', { name: 'Add step' }).click();
  await editor(page).getByRole('textbox', { name: 'Instructions' }).fill('Collect ideas');
  await selectOption(page, 'Duration', '3 minutes');
  await editor(page).getByRole('button', { name: 'Add step' }).click();
  await page.keyboard.type('What comes first?');
  await editor(page).getByRole('combobox', { name: 'Kind' }).last().click();
  await page.getByRole('option', { name: 'Vote' }).click();
  await editor(page).getByRole('button', { name: 'Save agenda' }).click();
  await expect(editor(page)).toHaveCount(0);
}

if (needsServer) {
  test('WRK-02 AK3: with "next" pressed should start one step after the other for everyone', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Two steps', aylin);
    const host = await openBoardPage(mira, board);
    const other = await openBoardPage(aylin, board);
    await prepare(host);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('button', { name: 'Start agenda' }).click();
    await expect(strip(other).getByText('Step 1 of 2')).toBeVisible();
    await expect(strip(other).getByText('Collect ideas')).toBeVisible();
    await expect(strip(other).getByRole('timer')).toContainText(/^(3:00|2:5\d)/);
    await host.keyboard.press('Escape');

    await strip(host).getByRole('button', { name: 'Next step' }).click();

    await expect(strip(other).getByText('Step 2 of 2')).toBeVisible();
    await expect(
      other.getByRole('region', { name: 'Vote', exact: true }).getByText('3 of 3 votes left'),
    ).toBeVisible();
  });

  test('WRK-02: with the running step opened should lead to any other one with the keyboard', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Any step', aylin);
    const host = await openBoardPage(mira, board);
    const other = await openBoardPage(aylin, board);
    await prepare(host);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('button', { name: 'Start agenda' }).click();
    await host.keyboard.press('Escape');
    await host.setViewportSize({ width: 375, height: 812 });
    const steps = strip(host).getByRole('button', { name: /^Step \d of 2$/ });
    const items = host.getByRole('menuitem');
    // Firefox takes the focus for one of the mouse until a key has moved it.
    await steps.focus();
    await host.keyboard.press('Tab');
    await host.keyboard.press('Shift+Tab');
    await expect(steps).toBeFocused();
    await host.keyboard.press('Enter');
    await expect(items).toHaveCount(2);
    await expect(items.first()).toHaveAttribute('aria-current', 'step');
    await expect(items.first()).toBeFocused();
    await expectAccessible(host, true);
    expect(await overflow(host)).toBe(0);
    await host.keyboard.press('Escape');
    await expect(steps).toBeFocused();
    await host.keyboard.press('Enter');
    await expect(items.first()).toBeFocused();

    await host.keyboard.press('ArrowDown');
    await host.keyboard.press('Enter');

    await expect(strip(other).getByText('Step 2 of 2')).toBeVisible();
    await expect(steps).toHaveText('Step 2 of 2');
    await expect(steps).toBeFocused();
    await steps.click();
    await items.first().click();
    await expect(strip(other).getByText('Step 1 of 2')).toBeVisible();
  });

  test('WRK-02: with the agenda ended early should ask about the timer and begin again at the first step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Ended early'));
    await prepare(page);
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Start agenda' }).click();
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 375, height: 812 });
    const question = page.getByRole('dialog', { name: 'End the agenda?' });
    const end = strip(page).getByRole('button', { name: 'End agenda' });
    await end.click();
    await expect(question).toContainText('The timer will be removed.');
    await expectAccessible(page);
    expect(await overflow(page)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(strip(page).getByText('Step 1 of 2')).toBeVisible();
    await end.click();

    await question.getByRole('button', { name: 'End agenda' }).click();

    await expect(strip(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Start agenda' }).click();
    await expect(strip(page).getByText('Step 1 of 2')).toBeVisible();
  });

  test('WRK-02: with the agenda ended from the menu of the workshop should ask there as well', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Ended in the menu'));
    await prepare(page);
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Start agenda' }).click();
    const question = page.getByRole('dialog', { name: 'End the agenda?' });
    // The strip has the same button, but the menu lies in front.
    await page.getByRole('button', { name: 'End agenda' }).last().click();

    await question.getByRole('button', { name: 'End agenda' }).click();

    await expect(question).toHaveCount(0);
    await expect(strip(page)).toHaveCount(0);
  });

  test('WRK-02 AK3: with a hidden step and one that presents should save both and start the first', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Hidden step', aylin);
    const host = await openBoardPage(mira, board);
    const other = await openBoardPage(aylin, board);
    await openEditor(host);
    for (const kind of ['Write incognito', 'Present']) {
      await editor(host).getByRole('button', { name: 'Add step' }).click();
      await editor(host).getByRole('combobox', { name: 'Kind' }).last().click();
      await host.getByRole('option', { name: kind }).click();
    }
    await expect(editor(host).getByRole('combobox', { name: 'Names' })).toHaveCount(1);
    await expectAccessible(host);
    await editor(host).getByRole('button', { name: 'Save agenda' }).click();
    await expect(editor(host)).toHaveCount(0);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();

    await host.getByRole('button', { name: 'Start agenda' }).click();

    await expect(strip(other).getByText('Step 1 of 2')).toBeVisible();
    await expect(strip(other).getByRole('button', { name: "I'm done" })).toBeVisible({
      timeout: 20_000,
    });
  });

  test('WRK-02 AK3: with the agenda closed before it is saved should offer to go on with it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Closed early'));
    await openEditor(page);
    await editor(page).getByRole('button', { name: 'Add step' }).click();
    await editor(page).getByRole('textbox', { name: 'Instructions' }).fill('Collect ideas');
    await editor(page).getByRole('button', { name: 'Close' }).click();
    await expect(editor(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Go on editing' }).click();

    await expect(editor(page).getByRole('textbox', { name: 'Instructions' })).toHaveValue(
      'Collect ideas',
    );
    await editor(page).getByRole('button', { name: 'Save agenda' }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Go on editing' })).toHaveCount(0);
  });

  test('WRK-02 AK3: with the agenda changed by somebody else should keep the own one for a second try', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Two agendas', aylin);
    const host = await openBoardPage(mira, board);
    const other = await openBoardPage(aylin, board);
    for (const [page, brief] of [
      [host, 'Mine'],
      [other, 'Theirs'],
    ] as const) {
      await openEditor(page);
      await editor(page).getByRole('button', { name: 'Add step' }).click();
      await editor(page).getByRole('textbox', { name: 'Instructions' }).fill(brief);
    }
    await editor(other).getByRole('button', { name: 'Save agenda' }).click();
    await expect(editor(other)).toHaveCount(0);
    await editor(host).getByRole('button', { name: 'Save agenda' }).click();
    await expect(host.getByText('Save again to use your agenda.')).toBeVisible();
    await expect(editor(host).getByRole('textbox', { name: 'Instructions' })).toHaveValue('Mine');

    await editor(host).getByRole('button', { name: 'Save agenda' }).click();

    await expect(editor(host)).toHaveCount(0);
    await other.getByRole('button', { name: 'Workshop', exact: true }).click();
    await other.getByRole('button', { name: 'Edit agenda' }).click();
    await expect(editor(other).getByRole('textbox', { name: 'Instructions' })).toHaveValue('Mine');
  });

  test('WRK-02 AK3: with a vote without a question should not be saved', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'No question'));
    await openEditor(page);
    await editor(page).getByRole('button', { name: 'Add step' }).click();

    await selectOption(page, 'Kind', 'Vote');

    await expect(editor(page).getByRole('button', { name: 'Save agenda' })).toBeDisabled();
  });

  test('BAR-08 AK1: with a phone should prepare an agenda without violation', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/boards/${await createBoard(mira, baseURL, 'Phone')}`);
    await openEditor(page);

    await editor(page).getByRole('button', { name: 'Add step' }).click();

    await expect(editor(page).getByText('Step 1 of 1')).toBeVisible();
    await expectAccessible(page);
    expect(await overflow(page)).toBe(0);
    expect(await tooSmall(page, 24)).toEqual([]);
  });
}

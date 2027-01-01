import { expect } from '@playwright/test';
import { findInOverview } from '../board-page.ts';
import { selectOption } from '../fixtures.ts';
import { createBoard, idOf, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { answerOf } from '../answers.ts';
import { isRecord } from '../../../scripts/json.ts';

// Everything here runs against the real servers with the demo people.
if (needsServer) {
  test('ZUG-02 AK1, AK5: with a board address opened while signed out should lead there after one click', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const board = await createBoard(await signIn('mira'), baseURL, 'Lending rules');
    const page = await (await openBrowser()).newPage();
    await page.goto(`/boards/${board}`);
    await expect(page.getByRole('button', { name: /Sandhoff|Perlich|Torun/ })).toHaveCount(3);

    await page.getByRole('button', { name: 'Mira Sandhoff' }).click();

    await expect(page).toHaveURL(`/boards/${board}`);
    await expect(page.getByText('Lending rules')).toBeVisible();
  });

  test('ZUG-02 AK6: with a foreign address to return to should lead to the overview', async ({
    page,
  }) => {
    await page.goto('/sign-in?returnTo=//example.org/x');

    await page.getByRole('button', { name: 'Mira Sandhoff' }).click();

    await expect(page).toHaveURL('/');
  });

  test('BRD-02 AK1, AK2: with "New board" should create a personal board and open it', async ({
    signIn,
    baseURL,
  }) => {
    const aylin = await signIn('aylin');
    // Without any there is a note to write on instead of the button.
    await createBoard(aylin, baseURL, 'First board');
    const page = await openPage(aylin, '/');

    await page.getByRole('button', { name: 'New board' }).click();

    await expect(page).toHaveURL(/\/boards\/[\da-f-]{36}$/);
    const id = page.url().split('/').at(-1) ?? '';
    const board = await answerOf(await aylin.request.get(`/api/boards/${id}`), isRecord);
    expect(board).toMatchObject({ name: 'Untitled board', right: 'full' });
  });

  test('ZUG-09 AK2, BRD-01 AK2: with access given in the dialog should appear in the overview of that person', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const name = `Tool wall ${crypto.randomUUID().slice(0, 8)}`;
    await createBoard(mira, baseURL, name);
    const page = await openPage(mira, '/');
    await findInOverview(page, name);
    await page
      .getByRole('button', { name: `Share ${name}` })
      .first()
      .click();
    await page.getByLabel('Add a person').click();
    await page.getByRole('option', { name: 'Aylin Torun' }).click();

    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('You and 1 other person have access.')).toBeVisible();

    const overview = await openPage(await signIn('aylin'), '/');
    await findInOverview(overview, name);
    const card = overview.getByRole('listitem').filter({ hasText: name }).first();
    await expect(card).toContainText('Shared by Mira Sandhoff');
    await expect(card).toContainText('New for you');
  });

  test('ZUG-10 AK2, ZUG-13 AK1: with a board of someone else should look like a board that does not exist', async ({
    signIn,
    baseURL,
  }) => {
    const board = await createBoard(await signIn('mira'), baseURL, 'Private');

    const page = await openPage(await signIn('jonas'), `/boards/${board}`);

    await expect(page.getByRole('alert')).toContainText(
      'This board does not exist, or you do not have access.',
    );
  });

  test('BRD-02 AK2: with a guest should offer no new board', async ({ signIn, baseURL }) => {
    const lotte = await signIn('lotte');
    await createBoard(await signIn('mira'), baseURL, 'For guests', lotte);
    const page = await openPage(lotte, '/');

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Lotte');
    await expect(page.getByRole('article').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'New board' })).toHaveCount(0);
  });

  test('PER-01 AK3, SPR-02 AK3, PER-06 AK1: with language and scheme changed should apply on another device', async ({
    signIn,
    openBrowser,
    baseURL,
    browserName,
  }) => {
    // Preferences belong to the account, so each browser under test uses a person of its own.
    const person = browserName === 'webkit' ? 'emil' : 'lotte';
    const first = await signIn(person);
    const page = await openPage(first, '/');
    await page.getByRole('button', { name: /settings/ }).click();
    await selectOption(page, 'Colour scheme', 'Dark');
    await selectOption(page, 'Language', 'Deutsch');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');

    // The other helper would choose a language for the account again.
    const other = await (await openBrowser()).newPage();
    await other.goto('/sign-in');
    await other.getByRole('button', { name: person }).click();
    await expect(other).toHaveURL('/');

    await expect(other.locator('html')).toHaveAttribute('lang', 'de');
    await expect(other.locator('html')).toHaveClass(/dark/);
    await first.request.patch('/api/me/preferences', {
      data: { language: null, colorScheme: 'system' },
      headers: { origin: baseURL ?? '' },
    });
  });

  test('ZUG-03 AK3: with "Sign out everywhere" should end the session on other devices too', async ({
    signIn,
    openBrowser,
  }) => {
    const page = await (await openBrowser()).newPage();
    // No other test is signed in as this person for longer than a moment.
    await page.goto('/sign-in');
    await page.getByRole('button', { name: 'Jonas Perlich' }).click();
    await expect(page).toHaveURL('/');
    const other = await signIn('jonas');
    await idOf(other);

    await page.getByRole('button', { name: /settings/ }).click();
    await page.getByRole('button', { name: 'Sign out everywhere' }).click();

    await expect(page.getByText('You are signed out on all devices.')).toBeVisible();
    await expect
      .poll(async () => (await other.request.get('/api/me')).status(), { timeout: 5000 })
      .toBe(401);
  });
}

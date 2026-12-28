import { expect, type BrowserContext, type Page } from '@playwright/test';
import { openBoardPage } from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, idOf, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const personButton = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: /settings and sign out/ });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Notifications' });

async function openList(page: Page): Promise<void> {
  await personButton(page).click();
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(panel(page)).toBeVisible();
  // Only then it is known whether anything is unread.
  await expect(
    panel(page).getByRole('list').or(panel(page).getByText('No notifications yet.')),
  ).toBeVisible();
}

/** Mira writes a comment for somebody. */
async function mention(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
  person: string,
): Promise<void> {
  const response = await context.request.post(`/api/boards/${board}/comments`, {
    data: {
      id: crypto.randomUUID(),
      comment: crypto.randomUUID(),
      anchor: { type: 'point', at: { x: -150, y: -150 } },
      body: [
        { type: 'mention', person },
        { type: 'text', text: ' can you help?' },
      ],
    },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.ok()).toBe(true);
}

if (needsServer) {
  test('SPR-01: with a German browser should name the button to close a panel in German', async ({
    signIn,
  }) => {
    const page = await openPage(await signIn('emil', 'de-DE'), '/');
    await page
      .getByRole('banner')
      .getByRole('button', { name: /Einstellungen und Abmelden/ })
      .click();
    await page.getByRole('button', { name: /^Mitteilungen/ }).click();

    const opened = page.getByRole('dialog', { name: 'Mitteilungen' });
    await opened.getByRole('button', { name: 'Schließen' }).click();

    await expect(opened).toHaveCount(0);
  });

  test('ZUS-08 AK2: with a mention should lead from the overview to the comment', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const name = `Tool wall ${crypto.randomUUID().slice(0, 8)}`;
    const board = await createBoard(mira, baseURL, name, aylin);
    await mention(mira, baseURL, board, await idOf(aylin));
    const page = await openPage(aylin, '/');
    await openList(page);

    await panel(page)
      .getByRole('button', { name: `Mira Sandhoff mentioned you on “${name}”.` })
      .click();

    await expect(page).toHaveURL(new RegExp(`/boards/${board}`));
    await expect(page.getByRole('dialog', { name: 'Comment' }).getByRole('log')).toContainText(
      '@Aylin Torun can you help?',
    );
  });

  test('ZUS-08 AK2: with a board open should count a new mention at once', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, lotte] = [await signIn('mira'), await signIn('lotte')];
    const board = await createBoard(mira, baseURL, 'Tool wall', lotte);
    const page = await openBoardPage(lotte, board);
    await openList(page);
    const readAll = panel(page).getByRole('button', { name: 'Mark all as read' });
    if (await readAll.isVisible()) await readAll.click();
    await page.keyboard.press('Escape');
    await expect(personButton(page)).not.toHaveAccessibleName(/unread/);

    await mention(mira, baseURL, board, await idOf(lotte));

    await expect(personButton(page)).toHaveAccessibleName(/1 unread notification$/);
  });

  test('ZUG-13 AK2: with a request allowed from the list should let the person in', async ({
    signIn,
    baseURL,
  }) => {
    const [aylin, emil] = [await signIn('aylin'), await signIn('emil')];
    const name = `Recipes ${crypto.randomUUID().slice(0, 8)}`;
    const board = await createBoard(aylin, baseURL, name);
    const asking = await openPage(emil, `/boards/${board}`);
    await asking.getByRole('button', { name: 'Ask for access' }).click();
    await expect(asking.getByText('If the board exists')).toBeVisible();
    const page = await openPage(aylin, '/');
    await openList(page);
    const entry = panel(page).getByRole('listitem').filter({ hasText: name });
    await expectAccessible(page, true);

    await entry.getByRole('button', { name: 'Allow' }).click();

    await expect(page.getByText(`Emil Brandstetter can now view “${name}”.`)).toBeVisible();
    await expect(entry.getByRole('button', { name: 'Allow' })).toHaveCount(0);
    expect((await emil.request.get(`/api/boards/${board}`)).status()).toBe(200);
  });

  test('ZUG-13 AK2: with a request declined by keyboard should keep the board closed', async ({
    signIn,
    baseURL,
  }) => {
    const [aylin, emil] = [await signIn('aylin'), await signIn('emil')];
    const name = `Salaries ${crypto.randomUUID().slice(0, 8)}`;
    const board = await createBoard(aylin, baseURL, name);
    const asked = await emil.request.post('/api/access-requests', {
      data: { board },
      headers: { origin: baseURL ?? '' },
    });
    expect(asked.status()).toBe(202);
    const page = await openPage(aylin, '/');
    await openList(page);
    const entry = panel(page).getByRole('listitem').filter({ hasText: name });

    await entry.getByRole('button', { name: 'Decline' }).press('Enter');

    await expect(page.getByText('Request declined. Emil Brandstetter is not told')).toBeVisible();
    await expect(entry.getByRole('button', { name: 'Decline' })).toHaveCount(0);
    expect((await emil.request.get(`/api/boards/${board}`)).status()).toBe(404);
  });

  test('ZUS-08 AK3: with one kind switched off should remember the choice', async ({ signIn }) => {
    const page = await openPage(await signIn('jonas'), '/');
    await openList(page);
    const replies = panel(page).getByRole('switch', { name: 'Replies to my comments' });
    const before = await replies.isChecked();

    await replies.click();

    await expect(replies).toBeChecked({ checked: !before });
    await page.reload();
    await openList(page);
    await expect(replies).toBeChecked({ checked: !before });
    await expect(panel(page).getByRole('switch', { name: 'Mentions' })).toBeChecked();
  });

  test('BAR-01 AK1: with the list open on a phone should be accessible and fit', async ({
    signIn,
  }) => {
    const page = await openPage(await signIn('aylin'), '/');
    await page.setViewportSize({ width: 390, height: 760 });

    await openList(page);

    await expectAccessible(page);
    expect(await overflow(page)).toBe(0);
  });
}

import { expect } from '@playwright/test';
import { openBoardPage } from '../board-page.ts';
import { selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { strip, menuButton, put } from '../support/workshop.ts';

if (needsServer) {
  test('WRK-01 AK2: with the right to view should see the time but no control', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Only looking');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
    const page = await emil.newPage();

    await page.goto(`/boards/${board}`);

    await expect(strip(page).getByRole('timer')).toBeVisible();
    await expect(strip(page).getByRole('button')).toHaveCount(0);
    await expect(menuButton(page)).toHaveCount(0);
  });

  test('WRK-01 AK4: with somebody else moderating should name them and only offer to ask', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'In charge', aylin);
    await put(mira, { baseURL, board }, 'timer', { durationMs: 300_000 });
    const page = await openBoardPage(aylin, board);

    await menuButton(page).click();

    await expect(page.getByText('Mira Sandhoff is facilitating.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start timer' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Take over' })).toBeVisible();
  });

  test('WRK-01 AK3: with the moderation handed over should name the new person', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Hand over', aylin);
    await put(mira, { baseURL, board }, 'moderator', { person: await idOf(mira) });
    await openBoardPage(aylin, board);
    const page = await openBoardPage(mira, board);
    await menuButton(page).click();
    await selectOption(page, 'Hand over to', 'Aylin Torun');

    await page.getByRole('button', { name: 'Hand over', exact: true }).click();

    await expect(page.getByText('Aylin Torun is facilitating.')).toBeVisible();
  });

  test('WRK-01 AK3: with the chosen person gone should not offer to hand the moderation over', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Gone', aylin);
    await put(mira, { baseURL, board }, 'moderator', { person: await idOf(mira) });
    const other = await openBoardPage(aylin, board);
    const page = await openBoardPage(mira, board);
    await menuButton(page).click();
    await selectOption(page, 'Hand over to', 'Aylin Torun');
    const handOver = page.getByRole('button', { name: 'Hand over', exact: true });
    await expect(handOver).toBeEnabled();

    await other.close();

    await expect(handOver).toBeDisabled();
  });

  test('WRK-01 AK4: with a request for the moderation granted should change hands', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Request', aylin);
    await put(mira, { baseURL, board }, 'moderator', { person: await idOf(mira) });
    const [host, asking] = [await openBoardPage(mira, board), await openBoardPage(aylin, board)];
    await menuButton(asking).click();
    await asking.getByRole('button', { name: 'Take over' }).click();
    await expect(host.getByText('Aylin Torun would like to facilitate.')).toBeVisible();

    await host.getByRole('button', { name: 'Hand over', exact: true }).click();

    await expect(asking.getByText('You are facilitating.')).toBeVisible();
  });
}

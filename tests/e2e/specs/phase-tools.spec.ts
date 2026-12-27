import { expect, type Page } from '@playwright/test';
import { objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Tools' });

if (needsServer) {
  test('WRK-02 AK2: with only notes given should offer the others nothing else until they want all tools', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Writing', aylin);
    const host = await openBoardPage(mira, board);
    await writeNotes(host, 'Start');
    const other = await openBoardPage(aylin, board);
    await expect(objectOn(other, 'Note, Straw: Start')).toBeVisible();
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('combobox', { name: 'Tools for everyone' }).click();
    await host.getByRole('option', { name: 'Note' }).click();
    await expect(toolbar(other).getByRole('button', { name: 'Shape' })).toHaveCount(0);
    await expect(toolbar(other).getByRole('button', { name: /^Note/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // An open list hides everything else from assistive technology.
    await host.keyboard.press('Escape');
    await host.keyboard.press('Escape');
    await expect(toolbar(host).getByRole('button', { name: 'Shape' })).toBeVisible();

    await toolbar(other).getByRole('button', { name: 'All tools' }).click();

    await expect(toolbar(other).getByRole('button', { name: 'Shape' })).toBeVisible();
  });

  test('WRK-02 AK2: with a second tool chosen before the first is saved should give the others both', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Quickly', aylin);
    const host = await openBoardPage(mira, board);
    await writeNotes(host, 'Start');
    const other = await openBoardPage(aylin, board);
    await expect(objectOn(other, 'Note, Straw: Start')).toBeVisible();
    const { promise: isAllowed, resolve: allow } = Promise.withResolvers<undefined>();
    await host.route(`**/api/boards/${board}/workshop`, async (route) => {
      if (route.request().method() === 'PATCH') await isAllowed;
      await route.continue();
    });
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('combobox', { name: 'Tools for everyone' }).click();
    await host.getByRole('option', { name: 'Note' }).click();

    await host.getByRole('option', { name: 'Text' }).click();

    await expect(host.getByRole('option', { selected: true })).toHaveText(['Note', 'Text']);
    allow(undefined);
    await expect(toolbar(other).getByRole('button', { name: 'Shape' })).toHaveCount(0);
    await expect(toolbar(other).getByRole('button', { name: /^Note/ })).toBeVisible();
    await expect(toolbar(other).getByRole('button', { name: /^Text/ })).toBeVisible();
  });

  test('WRK-02 AK2: with the phase for notes over should go back to selecting', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Afterwards', aylin);
    const allow = async (tools: string[] | null): Promise<void> => {
      const response = await mira.request.patch(`/api/boards/${board}/workshop`, {
        data: { tools },
        headers: { origin: baseURL ?? '' },
      });
      expect(response.status()).toBe(200);
    };
    const host = await openBoardPage(mira, board);
    await writeNotes(host, 'Start');
    const other = await openBoardPage(aylin, board);
    const tool = (name: RegExp) => toolbar(other).getByRole('button', { name });
    await allow(['select', 'hand', 'note']);
    await expect(tool(/^Note/)).toHaveAttribute('aria-pressed', 'true');

    await allow(null);

    await expect(tool(/^Select/)).toHaveAttribute('aria-pressed', 'true');
  });
}

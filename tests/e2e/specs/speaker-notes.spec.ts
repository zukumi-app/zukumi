import { expect } from '@playwright/test';
import { drawFrame, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

if (needsServer) {
  test('WRK-11 AK2: with notes that cannot be saved should keep them when the panel is closed, and not say saved', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const host = await openBoardPage(mira, await createBoard(mira, baseURL, 'Kept'));
    await writeNotes(host, 'Aside');
    await drawFrame(host, { x: 200, y: 120, title: 'Only' });
    await host.keyboard.press('Escape');
    const saved = host.getByRole('banner').getByText('Saved', { exact: true }).first();
    await expect(saved).toBeAttached();
    await host.route('**/presenter-notes/**', (route) =>
      route.request().method() === 'PUT' ? route.abort() : route.continue(),
    );
    const panel = host.getByRole('complementary', { name: 'Speaker notes' });
    const field = panel.getByRole('textbox', { name: 'Notes for this slide' });
    const openNotes = async (): Promise<void> => {
      await host.getByRole('button', { name: 'Workshop', exact: true }).click();
      await host.getByRole('button', { name: 'Speaker notes' }).click();
    };
    await openNotes();
    await expect(field).toBeEditable();

    await field.fill('Greet everybody');
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(field).toHaveCount(0);

    await expect(saved).toHaveCount(0);
    await openNotes();
    await expect(field).toHaveValue('Greet everybody');
    await host.unroute('**/presenter-notes/**');
    await expect(saved).toBeAttached({ timeout: 10_000 });
  });
}

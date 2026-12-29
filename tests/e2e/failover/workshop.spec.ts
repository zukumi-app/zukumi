import { expect, type BrowserContext, type Page } from '@playwright/test';
import { openBoardPage } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { connectionsOpenedBy } from '../stack.ts';

const strip = (page: Page) => page.getByRole('region', { name: 'Workshop' });

/** Opens the board again and again until the entry has chosen this instance. */
async function openOn(context: BrowserContext, board: string, instance: 1 | 2): Promise<Page> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const before = connectionsOpenedBy(instance);
    const page = await openBoardPage(context, board);
    if (connectionsOpenedBy(instance) > before) return page;
    await page.close();
    // The entry takes turns. One more request changes whose turn it is.
    if (attempt % 2 === 0) await context.request.get('/api/me');
  }
  throw new Error(`The entry never led to instance ${String(instance)}`);
}

test('WRK-03 AK2: with two people on different instances should share timer and brief', async ({
  signIn,
  baseURL,
}) => {
  const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
  const board = await createBoard(mira, baseURL, 'Two instances', aylin);
  const host = await openOn(mira, board, 1);
  const other = await openOn(aylin, board, 2);
  await host.getByRole('button', { name: 'Workshop', exact: true }).click();
  await host.getByRole('textbox', { name: 'Instructions' }).fill('Collect ideas');
  await host.getByRole('button', { name: 'Save', exact: true }).click();

  await host.getByRole('button', { name: 'Start timer' }).click();
  await host.getByRole('button', { name: '5 minutes', exact: true }).click();

  await expect(strip(other).getByText('Collect ideas')).toBeVisible();
  await expect(strip(other).getByRole('timer')).toContainText(/^(5:00|4:5\d)/);
});

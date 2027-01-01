import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  drawFrame,
  leaveFirstNote,
  objectOn,
  openBoardPage,
  settledCenterOf,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { toggleInView } from '../support/view-menu.ts';

const bar = (page: Page): Locator => page.getByRole('region', { name: 'Presentation' });
const place = (page: Page): Locator => bar(page).getByRole('status');
const slide = (page: Page, title: string): Locator => objectOn(page, `Frame: ${title}`);

async function prepare(
  mira: BrowserContext,
  baseURL: string | undefined,
  name: string,
  ...others: BrowserContext[]
): Promise<{ board: string; host: Page }> {
  const board = await createBoard(mira, baseURL, name, ...others);
  const host = await openBoardPage(mira, board);
  await leaveFirstNote(host);
  await drawFrame(host, { x: 200, y: 120, title: 'Welcome' });
  await drawFrame(host, { x: 200, y: 420, title: 'Ideas' });
  await host.keyboard.press('Escape');
  return { board, host };
}

async function writeNote(
  page: Page,
  { x, y }: { readonly x: number; readonly y: number },
  text: string,
): Promise<void> {
  await page.keyboard.press('n');
  await page.mouse.click(x, y);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
}

async function start(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'Workshop', exact: true }).click();
  await host.getByRole('button', { name: 'Start presentation' }).click();
  await expect(place(host)).toHaveText('Slide 1 of 2: Welcome');
}

if (needsServer) {
  test('WRK-11 AK5: with the full screen should take nothing back and hide the map', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await prepare(await signIn('mira'), baseURL, 'Only showing');
    await writeNote(host, { x: 800, y: 300 }, 'Kept');
    await toggleInView(host, 'Overview map');
    const map = host.getByRole('img', { name: /^Overview map/ });
    await expect(map).toBeVisible();
    await start(host);
    await bar(host).getByRole('button', { name: 'Full screen' }).click();
    await expect(host.getByRole('banner')).toBeHidden();
    await expect(map).toHaveCount(0);

    await host.keyboard.press('ControlOrMeta+z');
    await bar(host).getByRole('button', { name: 'Leave full screen' }).click();
    await bar(host).getByRole('button', { name: 'End presentation' }).click();

    await expect(map).toBeVisible();
    await expect(objectOn(host, 'Note, Straw: Kept')).toBeVisible();
  });

  test('WRK-11 AK3: with the next slide should not delete what was selected on the last one', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const { board, host } = await prepare(mira, baseURL, 'Out of sight', aylin);
    await start(host);
    const other = await openBoardPage(aylin, board);
    await expect(place(other)).toHaveText('Slide 1 of 2: Welcome');
    const { x, y } = await settledCenterOf(slide(other, 'Welcome'));
    await writeNote(other, { x, y }, 'Hello');
    await expect(objectOn(host, 'Note, Straw: Hello')).toBeVisible();
    await host.keyboard.press('PageDown');
    await expect(place(other)).toHaveText('Slide 2 of 2: Ideas');
    await expect(objectOn(other, 'Note, Straw: Hello')).toHaveCount(0);

    await other.keyboard.press('Delete');
    await host.keyboard.press('PageUp');

    await expect(place(other)).toHaveText('Slide 1 of 2: Welcome');
    await expect(objectOn(other, 'Note, Straw: Hello')).toBeVisible();
  });

  test('WRK-11 AK4: with the end on the full screen should bring the view from before back', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const { board, host } = await prepare(mira, baseURL, 'Back from full', aylin);
    const other = await openBoardPage(aylin, board);
    const before = await settledCenterOf(slide(other, 'Ideas'));
    await start(host);
    await bar(other).getByRole('button', { name: 'Watch' }).click();
    await bar(other).getByRole('button', { name: 'Full screen' }).click();
    await expect(other.getByRole('banner')).toBeHidden();

    await bar(host).getByRole('button', { name: 'End presentation' }).click();

    await expect(other.getByRole('banner')).toBeVisible();
    await expect
      .poll(async () => {
        const { x, y } = await settledCenterOf(slide(other, 'Ideas'));
        return Math.hypot(x - before.x, y - before.y);
      })
      .toBeLessThan(2);
  });

  test('WRK-11 AK5: with escape while the toolbar is moved should go on presenting', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await prepare(await signIn('mira'), baseURL, 'Still going');
    await start(host);
    const from = await settledCenterOf(host.getByRole('button', { name: 'Move the toolbar' }));
    await host.mouse.move(from.x, from.y);
    await host.mouse.down();
    await host.mouse.move(620, 400, { steps: 4 });

    await host.keyboard.press('Escape');
    await host.mouse.up();

    await expect(place(host)).toHaveText('Slide 1 of 2: Welcome');
  });
}

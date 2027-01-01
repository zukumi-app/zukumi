import { expect, type Locator, type Page } from '@playwright/test';
import { drawFrame, openBoardPage, showBoard, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** Every trail has one line that does not fade. */
const trail = (page: Page): Locator => page.locator('[data-trail]');
const tools = (page: Page): Locator => page.getByRole('toolbar', { name: 'Tools' });

async function press(page: Page): Promise<void> {
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(500, 340, { steps: 8 });
}

if (needsServer) {
  test('ZUS-12 AK1, AK2: with the laser pointer should show everybody a trail that goes again', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Laser', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'One');
    const other = await openBoardPage(aylin, board);
    await tools(page).getByRole('button', { name: 'Laser pointer' }).click();

    await press(page);

    // The first trail of a board waits for its code, so somebody goes on drawing.
    await page.mouse.move(600, 380, { steps: 8 });
    await expect(trail(page)).toHaveCount(1);
    await expect(trail(other)).toHaveCount(1);
    await page.mouse.up();
    await expect(trail(other)).toHaveCount(0);
    await expect(trail(page)).toHaveCount(0);
    await expect(page.getByRole('application').getByRole('group')).toHaveCount(1);
    await page.keyboard.press('Shift+l');
    await expect(tools(page).getByRole('button', { name: 'Select' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('ZUS-12 AK3: with the pointers of others hidden should show who draws, and only as long as they do', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Laser', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'One');
    const other = await aylin.newPage();
    await ownPreferences(other, { showOtherPointers: false });
    await showBoard(other, board);
    const name = other.getByText('Mira', { exact: false }).and(other.locator('[data-look] > *'));
    await page.keyboard.press('Shift+l');

    await press(page);

    await page.mouse.move(600, 380, { steps: 8 });
    await expect(trail(other)).toHaveCount(1);
    await expect(name).toHaveCount(1);
    await page.mouse.up();
    await page.mouse.move(400, 300, { steps: 8 });
    await expect(name).toHaveCount(0);
    await expect(trail(other)).toHaveCount(0);
  });

  test('ZUS-12 AK3: with the own pointer hidden should show others the laser pointer all the same', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Laser', aylin);
    const page = await mira.newPage();
    await ownPreferences(page, { showOwnPointer: false });
    await showBoard(page, board);
    await writeNotes(page, 'One');
    const other = await openBoardPage(aylin, board);
    await page.keyboard.press('Shift+l');

    await press(page);

    await page.mouse.move(600, 380, { steps: 8 });
    await expect(trail(other)).toHaveCount(1);
    await page.mouse.up();
    await expect(trail(other)).toHaveCount(0);
  });

  test('ZUS-12 AK4: with Incognito beginning should take the laser pointer away from everybody', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Laser', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'One');
    const other = await openBoardPage(aylin, board);
    await other.keyboard.press('Shift+l');
    await press(other);
    await other.mouse.move(600, 380, { steps: 8 });
    await expect(trail(page)).toHaveCount(1);

    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Start Incognito' }).click();
    await page
      .getByRole('dialog', { name: 'Incognito', exact: true })
      .getByRole('button', { name: 'Start', exact: true })
      .click();

    await expect(trail(page)).toHaveCount(0, { timeout: 20_000 });
    await expect(trail(other)).toHaveCount(0);
    await other.mouse.up();
    await other.keyboard.press('Shift+l');
    await press(other);
    await expect(trail(other)).toHaveCount(0);
    await other.mouse.up();
    await tools(page).getByRole('button', { name: 'Insert more' }).click();
    const list = page.getByRole('group', { name: 'Insert more' });
    await expect(list.getByRole('button', { name: 'Table' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Laser pointer' })).toHaveCount(0);
  });

  test('ZUS-12 AK5: with the laser pointer on the full screen should draw on the slide instead of turning it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Laser'));
    await writeNotes(page, 'Aside');
    await drawFrame(page, { x: 200, y: 120, title: 'Welcome' });
    await drawFrame(page, { x: 200, y: 420, title: 'Ideas' });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Start presentation' }).click();
    const bar = page.getByRole('region', { name: 'Presentation' });
    await bar.getByRole('button', { name: 'Full screen' }).click();
    await expect(page.getByRole('banner')).toBeHidden();
    const laser = bar.getByRole('button', { name: 'Laser pointer' });

    await laser.click();
    await expect(laser).toHaveAttribute('aria-pressed', 'true');
    await expectAccessible(page);
    await press(page);
    await page.mouse.move(600, 380, { steps: 8 });
    await expect(trail(page)).toHaveCount(1);
    await page.mouse.up();

    await expect(bar.getByRole('status')).toHaveText('Slide 1 of 2');
    await laser.click();
    await expect(laser).toHaveAttribute('aria-pressed', 'false');
  });
}

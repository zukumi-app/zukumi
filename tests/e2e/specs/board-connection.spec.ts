import { expect } from '@playwright/test';
import {
  networkOf,
  objectOn,
  openBoardPage,
  showBoard,
  statusLine,
  untilCaughtUp,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

if (needsServer) {
  test('ZUS-04 AK1: with the network gone should count what is waiting and save it later', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const network = await networkOf(page);
    const board = await createBoard(mira, baseURL, 'Offline');
    await Promise.all([untilCaughtUp(page), showBoard(page, board)]);
    await expect(writingField(page)).toBeFocused();
    network.cut();

    await page.keyboard.type('Written offline');
    await page.keyboard.press('Escape');
    await expect(statusLine(page, /^Offline.* 1 object/)).toBeVisible();
    network.restore();

    // The pauses between attempts grow while the network is gone.
    await expect(statusLine(page, 'Saved')).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(objectOn(page, 'Note, Straw: Written offline')).toBeVisible();
  });

  test('with the board open and no connection should show no mascot', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const network = await networkOf(page);
    const board = await createBoard(mira, baseURL, 'Unplugged');
    await Promise.all([untilCaughtUp(page), showBoard(page, board)]);

    network.cut();

    await expect(statusLine(page, /^Offline/)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-part=mascot]')).toHaveCount(0);
  });

  test('BRD-02 AK1: with the board renamed while the connection was gone should show the new name', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Before');
    const page = await mira.newPage();
    const network = await networkOf(page);
    await Promise.all([untilCaughtUp(page), showBoard(page, board)]);
    network.cut();
    await expect(statusLine(page, /^Offline/)).toBeVisible();
    const other = await openBoardPage(mira, board);
    const renamed = other.waitForResponse((response) => response.request().method() === 'PATCH');
    await other.getByLabel('Name of the board').fill('After');
    await other.getByLabel('Name of the board').press('Enter');
    await renamed;

    network.restore();

    await expect(page.getByLabel('Name of the board')).toHaveValue('After', { timeout: 20_000 });
  });

  test('ZFL-15 AK4: with no local storage should open the board and say what that means', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.addInitScript(() => {
      IDBFactory.prototype.open = () => {
        throw new DOMException('Denied', 'SecurityError');
      };
    });

    await showBoard(page, await createBoard(mira, baseURL, 'No storage'));

    await expect(
      page.getByText('This browser cannot keep changes for later.', { exact: false }),
    ).toBeVisible();
    await writeNotes(page, 'Still works');
    await expect(objectOn(page, 'Note, Straw: Still works')).toBeVisible();
  });

  test('BAR-05 AK4: with the connection lost and back should announce only the loss, and once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const network = await networkOf(page);
    await showBoard(page, await createBoard(mira, baseURL, 'Announcements'));
    await writeNotes(page, 'One');
    await expect(statusLine(page, 'Saved')).toBeVisible();
    const said: string[] = [];
    await page.exposeFunction('hear', (text: string) => said.push(text));
    await page.evaluate(() => {
      const region = document.querySelector('p[aria-live="polite"]');
      if (region === null) throw new Error('There is no live region');
      new MutationObserver(() => {
        hear(region.textContent);
      }).observe(region, { childList: true, characterData: true, subtree: true });
    });

    network.cut();
    await expect(statusLine(page, /^Offline/)).toBeVisible();
    network.restore();
    // The pauses between attempts grow while the network is gone.
    await expect(statusLine(page, 'Saved')).toBeVisible({ timeout: 20_000 });

    expect(said).toEqual(['Offline']);
  });
}

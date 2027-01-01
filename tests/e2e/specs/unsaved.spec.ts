import { expect, type BrowserContext, type Page } from '@playwright/test';
import {
  clickObject,
  networkOf,
  objectOn,
  openBoardPage,
  showBoard,
  statusLine,
  untilCaughtUp,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { chooseColor } from '../support/colors.ts';

const day = 24 * 60 * 60 * 1000;
const eightDays = 8 * day;

/** Opens a page and takes its network away, so that everything on it has to wait. */
async function openOffline(
  context: BrowserContext,
  board: string,
): Promise<{ page: Page; restore: () => void }> {
  const page = await context.newPage();
  const network = await networkOf(page);
  await Promise.all([untilCaughtUp(page), showBoard(page, board)]);
  await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
  network.cut();
  await expect(statusLine(page, /^Offline/)).toBeVisible();
  return { page, restore: network.restore };
}

async function writeInto(page: Page, note: string, text: string): Promise<void> {
  await clickObject(page, note);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
}

async function paint(page: Page, note: string, color: string): Promise<void> {
  await clickObject(page, note);
  await chooseColor(page.getByRole('toolbar', { name: 'Selected objects' }), color);
}

/** The pauses between attempts to connect grow while the network is gone. */
async function openUnsaved(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: 'Something was not saved' })
    .filter({ visible: true })
    .click({ timeout: 20_000 });
}

if (needsServer) {
  test('ZUS-05 AK2: with a kept text inserted should put it on the board for everyone', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Kept', aylin);
    const other = await openBoardPage(mira, board);
    await writeNotes(other, 'One');
    const { page, restore } = await openOffline(aylin, board);
    await writeInto(page, 'Note, Straw: One', 'ness');
    await clickObject(other, 'Note, Straw: One');
    await other.keyboard.press('Delete');
    restore();
    await openUnsaved(page);
    await expect(page.getByRole('dialog')).toContainText('Someone deleted this note.');

    await page.getByRole('button', { name: 'Insert as a new note' }).click();

    await expect(objectOn(other, 'Note, Straw: Oneness')).toBeVisible();
  });

  test('ZFL-13 AK4: with the storage of the tab full should still save every change', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Full'));
    await page.evaluate(() => {
      for (let size = 2 ** 23; size >= 1; size /= 2) {
        try {
          sessionStorage.setItem(`filler-${String(size)}`, 'x'.repeat(size));
        } catch {
          // The next half may still fit.
        }
      }
    });

    await writeNotes(page, 'One', 'Two');

    await expect(statusLine(page, 'Saved')).toBeVisible();
    await page.reload();
    await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
    await expect(objectOn(page, 'Note, Straw: Two')).toBeVisible();
  });

  test('ZFL-13 AK4: with a reload right after a step should still take it back', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Reloaded'));
    await writeNotes(page, 'One');
    await paint(page, 'Note, Straw: One', 'Mint');
    await page.reload();
    await expect(objectOn(page, 'Note, Mint: One')).toBeVisible();

    await page.keyboard.press('ControlOrMeta+z');

    await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
  });

  test('ZUS-04 AK2, ZUS-05: with two reloads in a row without a connection should have the text exactly once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const page = await mira.newPage();
    const network = await networkOf(page);
    await Promise.all([untilCaughtUp(page), showBoard(page, board)]);
    await expect(writingField(page)).toBeFocused();
    const note = (on: Page) => objectOn(on, /Bring the ladder/);
    network.cut();
    await page.keyboard.type('Bring the ladder');

    await page.reload();
    await expect(note(page)).toHaveCount(1);
    await page.reload();
    network.restore();

    await expect(statusLine(page, 'Saved')).toBeVisible({ timeout: 15_000 });
    await expect(note(page)).toHaveCount(1);
    const other = await openBoardPage(await signIn('mira'), board);
    await expect(note(other)).toHaveCount(1);
  });

  test('ZUG-03 AK1: with somebody else taking over right after a step should leave no steps in the tab', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Left'));
    await writeNotes(page, 'One');
    await page.getByRole('button', { name: /settings and sign out/ }).click();
    await page.getByRole('button', { name: 'Jonas Perlich' }).click();
    await expect(page).toHaveURL('/');

    const kept = await page.evaluate(() => Object.keys(sessionStorage).join());

    expect(kept).not.toContain('zukumi-history');
  });

  test('ZUS-05 AK2: with a kept text discarded should not show it again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Kept', aylin);
    const other = await openBoardPage(mira, board);
    await writeNotes(other, 'One');
    const { page, restore } = await openOffline(aylin, board);
    await writeInto(page, 'Note, Straw: One', 'ness');
    await clickObject(other, 'Note, Straw: One');
    await other.keyboard.press('Delete');
    restore();
    await openUnsaved(page);

    await page.getByRole('button', { name: 'Discard' }).click();

    await expect(page.getByText('Oneness')).toHaveCount(0);
    await page.reload();
    await expect(statusLine(page, 'Saved')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Something was not saved' })).toHaveCount(0);
  });

  test('ZUS-05 AK2: with a kept text discarded in the last moment of the page should not show it again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Kept', aylin);
    const other = await openBoardPage(mira, board);
    await writeNotes(other, 'One');
    const { page, restore } = await openOffline(aylin, board);
    await writeInto(page, 'Note, Straw: One', 'ness');
    await clickObject(other, 'Note, Straw: One');
    await other.keyboard.press('Delete');
    restore();
    await openUnsaved(page);
    await page.getByRole('button', { name: 'Discard' }).evaluate((button: HTMLElement) => {
      const discard = () => {
        button.click();
      };
      document.addEventListener('visibilitychange', discard, { capture: true, once: true });
    });

    await page.reload();

    await expect(statusLine(page, 'Saved')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Something was not saved' })).toHaveCount(0);
  });

  test('ZUS-05 AK2: with the right to edit taken away should name that as the reason', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Refused', aylin);
    await writeNotes(await openBoardPage(mira, board), 'One');
    const { page, restore } = await openOffline(aylin, board);
    await writeInto(page, 'Note, Straw: One', 'ness');
    await giveRight(mira, { baseURL, board, person: await idOf(aylin), right: 'view' });
    restore();

    await openUnsaved(page);

    const panel = page.getByRole('dialog');
    await expect(panel).toContainText('Oneness');
    await expect(panel).toContainText('You do not have permission to edit this board.');
    // Without the right the text could only get lost on the way to the board.
    await expect(panel.getByRole('button', { name: 'Insert as a new note' })).toHaveCount(0);
  });

  test('ZUS-04 AK4: with a newer value of someone else should count the own change and show the object', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Superseded', aylin);
    const other = await openBoardPage(mira, board);
    await writeNotes(other, 'One');
    const { page, restore } = await openOffline(aylin, board);
    await paint(page, 'Note, Straw: One', 'Mint');
    await page.keyboard.press('Escape');
    await paint(other, 'Note, Straw: One', 'Sky');
    await expect(objectOn(other, 'Note, Sky: One')).toBeVisible();
    restore();
    await openUnsaved(page);
    await expect(
      page.getByRole('heading', { name: '1 of your changes was superseded' }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Show on the board' }).click();
    await page.keyboard.press('Escape');

    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    await expect(objectOn(page, 'Note, Sky: One')).toBeInViewport({ ratio: 1 });
  });

  test('ZUS-05 AK2: with a change left behind for more than 30 days should offer to open its board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Left behind', aylin);
    await writeNotes(await openBoardPage(mira, board), 'One');
    const { page: left } = await openOffline(aylin, board);
    await writeInto(left, 'Note, Straw: One', 'ness');
    await expect(statusLine(left, /^Offline.* 1 object/)).toBeVisible();
    await left.close();
    const page = await aylin.newPage();
    await page.clock.install({ time: Date.now() + 31 * day });
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Left behind' }).first()).toBeVisible();
    await page.clock.fastForward(10_000);

    await page.getByRole('button', { name: 'Open board' }).click();

    await expect(page).toHaveURL(new RegExp(board));
    await openUnsaved(page);
    await expect(page.getByRole('dialog')).toContainText('Oneness');
  });

  test('ZUS-04 AK3: with one old change applied and one discarded should save only the first', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Old changes', aylin);
    const other = await openBoardPage(mira, board);
    await writeNotes(other, 'One', 'Two');
    const { page, restore } = await openOffline(aylin, board);
    await paint(page, 'Note, Straw: One', 'Mint');
    await paint(page, 'Note, Straw: Two', 'Mint');
    await expect(statusLine(page, /^Offline.* 2 objects/)).toBeVisible();
    await page.clock.setSystemTime(Date.now() + eightDays);
    restore();
    await page.reload();
    await openUnsaved(page);
    const changes = page.getByRole('dialog').getByRole('article');
    await expect(changes).toHaveCount(2);

    await changes.first().getByRole('button', { name: 'Apply' }).click();
    await expect(changes).toHaveCount(1);
    await changes.first().getByRole('button', { name: 'Discard' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(objectOn(other, 'Note, Mint: One')).toBeVisible();
    await expect(objectOn(other, 'Note, Straw: Two')).toBeVisible();
    await expect(objectOn(page, 'Note, Straw: Two')).toBeVisible();
  });

  test('ZUS-04 AK3: with an old change on its way to the board should not let it be discarded', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Applied slowly', aylin);
    const other = await openBoardPage(mira, board);
    await writeNotes(other, 'One');
    const { page, restore } = await openOffline(aylin, board);
    await paint(page, 'Note, Straw: One', 'Mint');
    await expect(statusLine(page, /^Offline.* 1 object/)).toBeVisible();
    await page.clock.setSystemTime(Date.now() + eightDays);
    restore();
    await page.reload();
    await openUnsaved(page);
    const change = page.getByRole('dialog').getByRole('article');
    await expect(change).toHaveCount(1);
    const released = Promise.withResolvers<undefined>();
    await page.route('**/_nuxt/*.js', async (route) => {
      await released.promise;
      await route.continue();
    });

    await change.getByRole('button', { name: 'Apply' }).click();

    await expect(change.getByRole('button', { name: 'Discard' })).toBeDisabled();
    await expect(change.getByRole('button', { name: 'Apply' })).toBeDisabled();
    released.resolve(undefined);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(objectOn(other, 'Note, Mint: One')).toBeVisible();
  });
}

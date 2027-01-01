import { expect } from '@playwright/test';
import {
  findInOverview,
  inBoardMenu,
  leaveFirstNote,
  objectOn,
  statusLine,
  writingField,
} from '../board-page.ts';
import { photo } from './boards.ts';
import { card, patience, type Run } from './run.ts';
import { moveEverything } from './work-ways.ts';

/** The search over all boards, and back. */
async function searchWays(run: Run, round: number): Promise<void> {
  const { page, measure } = run;
  await page.getByRole('searchbox', { name: 'Search boards' }).fill('zz');
  const link = page.getByRole('link', { name: 'Search the contents of all boards' });
  await link.waitFor(patience);
  await measure('Open the search', round, {
    act: () => link.click(),
    done: () => page.getByRole('searchbox', { name: 'Search all boards' }).waitFor(patience),
  });
  // Typing replaces what came along from the overview.
  await page.keyboard.press('ControlOrMeta+a');
  await measure('Search all boards', round, {
    act: () => page.keyboard.insertText(run.names.small).then(() => page.keyboard.press('End')),
    done: () => page.getByRole('heading', { name: run.names.small }).first().waitFor(patience),
  });
  await measure('Back to the overview', round, {
    act: () => page.goto('/'),
    done: () => run.overview('Mira Sandhoff'),
  });
}

/** What opens from the own name. */
async function panelWays(run: Run, round: number): Promise<void> {
  const { page, measure } = run;
  await run.openMenu('Mira Sandhoff');
  const notices = page.getByRole('dialog', { name: 'Notifications' });
  await measure('Open the notifications', round, {
    act: () => page.getByRole('button', { name: /^Notifications/ }).click(),
    done: () =>
      notices
        .getByRole('listitem')
        .first()
        .or(notices.getByText('No notifications yet.'))
        .first()
        .waitFor(patience),
  });
  await page.keyboard.press('Escape');
  await notices.waitFor({ state: 'hidden' });

  await run.openMenu('Mira Sandhoff');
  const settings = page.getByRole('dialog', { name: 'My settings' });
  await measure('Open the settings', round, {
    act: () => page.getByRole('button', { name: 'My settings' }).click(),
    done: () => settings.waitFor(patience),
  });
  await page.keyboard.press('Escape');
  await settings.waitFor({ state: 'hidden' });
}

/** Every kind of board twice, because the second time much is there already. */
async function openingWays(run: Run, round: number): Promise<void> {
  const { page, measure } = run;
  for (const visit of ['first', 'second'] as const) {
    for (const kind of ['small', 'large', 'pictured'] as const) {
      const link = card(page, run.names[kind]);
      await link.waitFor(patience);
      await measure(`Open a ${kind} board, ${visit} time`, round, {
        act: () => link.click(),
        done: run.boardIsThere,
        after:
          kind === 'pictured'
            ? { way: 'Load the pictures of a board', wait: run.quiet, untilLastAnswer: true }
            : undefined,
      });
      await measure('Leave a board', round, {
        act: run.toOverview,
        done: () => run.overview('Mira Sandhoff'),
      });
    }
  }
}

/** A new board with a picture on it, which stays open. */
async function creationWay(run: Run, round: number): Promise<void> {
  const { page, measure } = run;
  await measure('Create a board', round, {
    act: () => page.getByRole('button', { name: 'New board' }).click(),
    done: async () => {
      await run.boardIsThere();
      await writingField(page).waitFor(patience);
    },
  });
  await leaveFirstNote(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  const buffer = await photo(page, 2400, 1600);
  const stored = page.waitForResponse(
    (response) => response.request().method() === 'PUT' && response.url().includes('/media/'),
  );
  await measure('Upload a picture', round, {
    act: async () => (await chooser).setFiles({ name: 'wall.jpg', mimeType: 'image/jpeg', buffer }),
    done: async () => {
      await objectOn(page, /^Image/).waitFor(patience);
      await stored;
      await statusLine(page, 'Saved').first().waitFor(patience);
    },
  });
  await page.keyboard.press('Escape');
}

/** A template on the open board, and back to the overview. */
async function templateWay(run: Run, round: number): Promise<void> {
  const { page, measure } = run;
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Search for a command' }).fill('template');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Templates' });
  await dialog.getByRole('listitem').getByRole('button', { name: 'SWOT analysis' }).click();
  const template = dialog.getByRole('button', { name: 'Use template' });
  await template.waitFor(patience);
  await measure('Insert a template', round, {
    act: () => template.click(),
    done: async () => {
      await page.getByText('“SWOT analysis” is now on the board.').waitFor(patience);
      await statusLine(page, 'Saved').first().waitFor(patience);
    },
  });
  await run.toOverview();
  await run.overview('Mira Sandhoff');
}

/** What takes longest with many objects. The board stays open. */
async function exportWays(run: Run, round: number): Promise<void> {
  const { page, measure } = run;
  await card(page, run.names.large).click();
  await run.boardIsThere();
  await moveEverything(run, round);
  const entry = await inBoardMenu(page, 'Export …', { within: 'Export and files' });
  const exporting = page.getByRole('dialog', { name: 'Export board' });
  await measure('Preview of an export, large board', round, {
    act: () => entry.click(),
    done: () => exporting.getByRole('img', { name: 'Preview of the export' }).waitFor(patience),
  });
  const saved = page.waitForEvent('download', patience);
  await measure('Export a large board', round, {
    act: () => exporting.getByRole('button', { name: 'Download' }).click(),
    done: async () => (await saved).path(),
  });
  await page.keyboard.press('Escape');
  await exporting.waitFor({ state: 'hidden' });
}

/** A copy of the open board, which goes to the trash afterwards. */
async function copyWays(run: Run, round: number): Promise<void> {
  const { page, measure } = run;
  const copy = `A copy ${String(round)} of ${run.id}`;
  await (await inBoardMenu(page, 'Duplicate', { within: 'Board' })).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill(copy);
  await measure('Copy a large board', round, {
    act: () => page.getByRole('button', { name: 'Create copy' }).click(),
    done: () => page.getByText(`“${copy}” is ready.`).waitFor(patience),
  });
  await run.toOverview();
  await run.overview('Mira Sandhoff');
  // Nobody has opened the copy yet, so it may be behind the first page of the overview.
  await findInOverview(page, copy);
  await expect(page.getByRole('link', { name: /^Archive/ })).toHaveCount(0, patience);
  await page
    .getByRole('button', { name: `More actions for ${copy}` })
    .first()
    .click();
  const trash = page.getByRole('menuitem', { name: 'Move to trash' });
  await trash.waitFor(patience);
  await measure('Delete a board', round, {
    act: () => trash.click(),
    done: () => page.getByText(`“${copy}” is in the trash.`).waitFor(patience),
  });
}

/** Everything around boards, from the overview and back to it. */
export async function boardWays(run: Run, round: number): Promise<void> {
  for (const go of [
    ...[searchWays, panelWays, openingWays, creationWay],
    ...[templateWay, exportWays, copyWays],
  ])
    await go(run, round);
}

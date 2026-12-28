import type { Page } from '@playwright/test';
import { objectOn, settledCenterOf, showBoard, statusLine, writingField } from '../board-page.ts';
import { selectOption } from '../fixtures.ts';
import { createBoard } from '../real-server.ts';
import { address } from '../stack.ts';
import { patience, type Run } from './run.ts';

/** Two pictures later everything the key has caused is on the screen. */
function drawn(page: Page): Promise<unknown> {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(resolve);
        });
      }),
  );
}

/** What everybody does first on a board, while most of the page has just begun to load. */
async function firstWays({ page, measure, boardIsThere }: Run, round: number): Promise<void> {
  await statusLine(page, 'Saved').first().waitFor(patience);
  await page.reload();
  await boardIsThere();
  const { x, y } = await settledCenterOf(objectOn(page, /^Note: Bring the ladder/));
  const bar = page.getByRole('toolbar', { name: 'Selected objects' });
  await measure('Select a note right after opening', round, {
    act: () => page.mouse.click(x, y),
    done: () => bar.waitFor(patience),
  });
  await measure('Open the menu of a note', round, {
    act: () => page.mouse.click(x, y, { button: 'right' }),
    done: () => page.getByRole('menu').waitFor(patience),
  });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

/** Leaves two shapes behind that are connected. */
async function shapeWay({ page, measure }: Run, round: number): Promise<void> {
  for (const [x, text] of [
    [200, 'First'],
    [440, 'Second'],
  ] as const) {
    await page.keyboard.press('o');
    await page.mouse.click(x, 250);
    await writingField(page).waitFor(patience);
    await page.keyboard.insertText(text);
    await page.keyboard.press('Escape');
    await objectOn(page, `Ellipse: ${text}`).waitFor(patience);
  }
  await page.keyboard.press('l');
  await measure('Connect two shapes', round, {
    act: async () => {
      await page.mouse.move(200, 250);
      await page.mouse.down();
      await page.mouse.move(440, 250, { steps: 4 });
      await page.mouse.up();
    },
    done: () => objectOn(page, /^Connector/).waitFor({ state: 'attached', timeout: 30_000 }),
  });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

async function searchWay({ page, measure }: Run, round: number): Promise<void> {
  const panel = page.getByRole('search', { name: 'Search this board' });
  await page.keyboard.press('ControlOrMeta+f');
  await panel.getByRole('searchbox').waitFor(patience);
  await page.keyboard.insertText('ladde');
  await measure('Search on a board', round, {
    act: () => page.keyboard.press('r'),
    done: () => panel.getByRole('status').filter({ hasText: 'Result 1 of 1' }).waitFor(patience),
  });
  await page.keyboard.press('Escape');
}

async function sharingWays({ page, measure }: Run, round: number, name: string): Promise<void> {
  const copying = page.getByRole('button', { name: 'Copy link' });
  await measure('Open the sharing', round, {
    act: () => page.getByRole('button', { name: `Share ${name}` }).click(),
    done: () => copying.waitFor(patience),
  });
  await selectOption(page, 'People with the link', 'Can edit');
  await measure('Copy a link', round, {
    act: () => copying.click(),
    done: () =>
      page.waitForFunction(
        () => [...document.querySelectorAll('input')].some(({ value }) => value.includes('/join#')),
        undefined,
        patience,
      ),
  });
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
}

const workshopButton = (page: Page) => page.getByRole('button', { name: 'Workshop', exact: true });

async function voteWay({ page, measure }: Run, round: number): Promise<void> {
  const vote = page.getByRole('button', { name: 'Start vote' });
  await measure('Open the workshop menu', round, {
    act: () => workshopButton(page).click(),
    done: () => vote.waitFor(patience),
  });
  await vote.click();
  await page.getByRole('textbox', { name: 'Question' }).fill('What comes first?');
  await measure('Start a vote', round, {
    act: () => page.getByRole('button', { name: 'Start vote' }).click(),
    done: () =>
      page
        .getByRole('region', { name: 'Vote', exact: true })
        .getByText('What comes first?')
        .waitFor(patience),
  });
}

async function incognitoWay(run: Run, round: number, name: string): Promise<void> {
  const { page, measure } = run;
  const incognito = await createBoard(run.helper, address, `${name} hidden`);
  await showBoard(page, incognito);
  await writingField(page).waitFor(patience);
  await page.keyboard.insertText('Open');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await workshopButton(page).click();
  await page.getByRole('button', { name: 'Start Incognito' }).click();
  const dialog = page.getByRole('dialog', { name: 'Incognito', exact: true });
  await dialog.waitFor(patience);
  await measure('Start Incognito', round, {
    act: () => dialog.getByRole('button', { name: 'Start', exact: true }).click(),
    done: () => dialog.waitFor({ state: 'hidden', timeout: 30_000 }),
  });
}

/** What people do on a board again and again. */
export async function workOnBoard(run: Run, round: number): Promise<void> {
  const { page, measure } = run;
  const name = `Work ${crypto.randomUUID().slice(0, 8)}`;
  await showBoard(page, await createBoard(run.helper, address, name));
  await writingField(page).waitFor(patience);
  await page.keyboard.insertText('Bring the ladder');
  await measure('Go on to the next note', round, {
    act: () => page.keyboard.press('Tab'),
    done: () => objectOn(page, /^Note/).nth(1).waitFor({ state: 'attached', timeout: 30_000 }),
  });
  await page.keyboard.insertText('Who has the keys?');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await firstWays(run, round);
  await shapeWay(run, round);
  await searchWay(run, round);
  await sharingWays(run, round, name);
  await voteWay(run, round);
  await incognitoWay(run, round, name);
}

/** Everything on a large board at once, which is the hardest a key can ask for. */
export async function moveEverything({ page, measure }: Run, round: number): Promise<void> {
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('toolbar', { name: 'Selected objects' }).waitFor(patience);
  await drawn(page);
  const saving = {
    way: 'Save it on a large board',
    wait: async () => {
      // For the first second the line still shows how it was before.
      await page.waitForTimeout(1_500);
      await statusLine(page, 'Saved').first().waitFor(patience);
    },
  };
  await measure('Move everything on a large board', round, {
    act: () => page.keyboard.press('ArrowRight'),
    done: () => drawn(page),
    after: saving,
  });
  await measure('Undo it on a large board', round, {
    act: () => page.keyboard.press('ControlOrMeta+z'),
    done: () => drawn(page),
    after: saving,
  });
  await page.keyboard.press('Escape');
}

import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  clickObject,
  objectOn,
  openBoardPage,
  openBoardSettings,
  settledCenterOf,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createAssigningBoard, createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { numberIn } from '../answers.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const entry = (page: Page): Locator =>
  page.getByRole('menuitem', { name: 'Assigned to', exact: true });
const given = (page: Page): Locator => objectOn(page, /taken care of by/);
const figure = (page: Page): Locator => objectOn(page, /^Figure of/);

/** Drags the own figure, which is the first in the header, onto a note. */
async function dragOwnFigure(page: Page, note: RegExp): Promise<void> {
  const box = await page.getByRole('button', { name: /here, show all$/ }).boundingBox();
  if (box === null) throw new Error('Nobody is here');
  const { x, y } = await settledCenterOf(objectOn(page, note));
  await page.mouse.move(box.x + 14, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.up();
}

/** A note Mira takes care of, on a board that has been told to stop offering it. */
async function openTurnedOff(mira: BrowserContext, baseURL: string | undefined): Promise<Page> {
  const board = await createAssigningBoard(mira, baseURL, 'No longer');
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'Paint');
  await page.keyboard.press('ControlOrMeta+Shift+m');
  await expect(given(page)).toHaveCount(1);
  const details = await mira.request.get(`/api/boards/${board}`);
  const version = await numberIn(details, 'version');
  const response = await mira.request.patch(`/api/boards/${board}`, {
    data: { allowsAssigning: false },
    headers: { origin: baseURL ?? '', 'if-match': `"${String(version)}"` },
  });
  expect(response.ok()).toBe(true);
  await page.reload();
  await expect(given(page)).toHaveCount(1);
  return page;
}

if (needsServer) {
  test('OBJ-09 AK7: with a new board should offer nothing to assign until somebody turns it on in the settings', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Quiet'));
    await writeNotes(page, 'Paint');
    await clickObject(page, /: Paint\b/);
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Shift+m');
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /assign/i })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await dragOwnFigure(page, /: Paint\b/);

    // It stands there like anywhere else on the board, and nobody has to be told anything.
    await expect(figure(page)).toHaveCount(1);
    await expect(given(page)).toHaveCount(0);
    await expect(page.getByText(/turned off/)).toHaveCount(0);
    await expectAccessible(page);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(figure(page)).toHaveCount(0);
    const settings = await openBoardSettings(page);
    await settings.getByRole('switch', { name: 'Assigning' }).click();
    await expect(settings.getByRole('switch', { name: 'Assigning' })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);
    await clickObject(page, /: Paint\b/);
    await page.keyboard.press('Shift+F10');
    await expect(entry(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(entry(page)).toHaveCount(0);
    await dragOwnFigure(page, /: Paint\b/);
    await expect(given(page)).toHaveCount(1);
  });

  test('OBJ-09 AK7: with somebody who may only edit should put the figure on the board and assign nothing', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Quiet', aylin);
    await writeNotes(await openBoardPage(mira, board), 'Paint');
    const page = await openBoardPage(aylin, board);

    await dragOwnFigure(page, /: Paint\b/);

    await expect(figure(page)).toHaveCount(1);
    await expect(given(page)).toHaveCount(0);
  });

  test('OBJ-09 AK7: with assigning turned off later should keep who is in charge and let them be taken off by keyboard', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openTurnedOff(await signIn('mira'), baseURL);
    await clickObject(page, /: Paint\b/);
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press('Shift+F10');
    const release = page.getByRole('menuitem', { name: 'Remove assignment' });
    await expect(release).toBeVisible();
    await expect(entry(page)).toHaveCount(0);

    await release.focus();
    await page.keyboard.press('Enter');

    await expect(given(page)).toHaveCount(0);
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    await expect(release).toHaveCount(0);
  });

  test('OBJ-09 AK7: with assigning turned off later should select with a click on the name and take it off by pulling', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openTurnedOff(await signIn('mira'), baseURL);
    await settledCenterOf(given(page));
    const box = await given(page).boundingBox();
    if (box === null) throw new Error('The note is not visible');
    const [x, y] = [box.x + box.width * 0.85, box.y + box.height * 0.94];

    await page.mouse.click(x, y);

    await expect(page.getByRole('dialog', { name: 'Assigned to' })).toHaveCount(0);
    await expect(page.locator('[role=group][aria-current=true]')).toHaveCount(1);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(240, 500, { steps: 10 });
    await page.mouse.up();
    await expect(given(page)).toHaveCount(0);
  });
}

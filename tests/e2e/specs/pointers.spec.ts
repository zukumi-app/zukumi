import { expect, type Page } from '@playwright/test';
import { clickObject, objectOn, openBoardPage, showBoard, writeNotes } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

async function choose(page: Page, person: string, name: string): Promise<void> {
  await page.getByRole('button', { name: person }).click();
  await page.getByRole('button', { name: 'My settings' }).click();
  await page.getByRole('switch', { name }).click();
  await expect(page.getByRole('switch', { name })).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('switch', { name })).toHaveCount(0);
}

/** The name that moves along with a pointer on the canvas. */
function pointerOf(page: Page, person: string) {
  return page.locator('[data-area=canvas]').getByText(person);
}

if (needsServer) {
  test('ZUS-02 AK3, PER-01 AK1: with the own pointer switched off should hide it from others', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Pointers', aylin);
    const other = await openBoardPage(mira, board);
    await writeNotes(other, 'One');
    const page = await aylin.newPage();
    await ownPreferences(page);
    await showBoard(page, board);
    await page.mouse.move(300, 300);
    await page.mouse.move(320, 320);
    await expect(pointerOf(other, 'Aylin Torun')).toBeVisible();

    await choose(page, 'Aylin Torun', 'Show my pointer to others');

    await expect(pointerOf(other, 'Aylin Torun')).toBeHidden();
    await page.mouse.move(400, 400, { steps: 5 });
    await clickObject(page, 'Note, Straw: One');
    await page.keyboard.press('Delete');
    // What came after the movement has arrived, the pointer has not.
    await expect(objectOn(other, 'Note, Straw: One')).toHaveCount(0);
    await expect(pointerOf(other, 'Aylin Torun')).toBeHidden();
  });

  test('ZUS-02 AK3: with the pointers of others switched off should hide them on the own page only', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const jonas = await signIn('jonas');
    const board = await createBoard(mira, baseURL, 'Pointers', aylin, jonas);
    const moving = await openBoardPage(mira, board);
    await writeNotes(moving, 'One');
    // A selected object carries the name as well.
    await moving.keyboard.press('Escape');
    const third = await openBoardPage(jonas, board);
    const page = await aylin.newPage();
    await ownPreferences(page);
    await showBoard(page, board);
    await moving.mouse.move(300, 300);
    await moving.mouse.move(320, 320);
    await expect(pointerOf(page, 'Mira Sandhoff')).toBeVisible();

    await choose(page, 'Aylin Torun', 'Show the pointers of others');

    await expect(pointerOf(page, 'Mira Sandhoff')).toBeHidden();
    await moving.mouse.move(400, 400, { steps: 5 });
    await expect(pointerOf(third, 'Mira Sandhoff')).toBeVisible();
    await expect(pointerOf(page, 'Mira Sandhoff')).toBeHidden();
  });

  test('ZUS-02 AK3: with one click beside the search should hide the pointers of others, also after a reload', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Pointers', aylin);
    const page = await aylin.newPage();
    await ownPreferences(page);
    await showBoard(page, board);
    const header = page.getByRole('banner');
    const pointers = header.getByRole('button', { name: 'Show the pointers of others' });
    // Stands there as well while nobody else is here.
    await expect(pointers).toHaveAttribute('aria-pressed', 'true');
    const before = await header.getByRole('button', { name: 'Comments' }).boundingBox();
    const moving = await openBoardPage(mira, board);
    await writeNotes(moving, 'One');
    await moving.mouse.move(300, 300);
    await moving.mouse.move(320, 320);
    // Beside the pointer and at the selected note.
    const names = pointerOf(page, 'Mira Sandhoff').filter({ visible: true });
    await expect(names).toHaveCount(2);
    expect(await header.getByRole('button', { name: 'Comments' }).boundingBox()).toEqual(before);

    await pointers.hover();
    await expect(page.getByRole('tooltip')).toContainText('Show the pointers of others');
    await pointers.click();

    await expect(pointers).toHaveAttribute('aria-pressed', 'false');
    await expect(names).toHaveCount(1);
    await expect(header.getByRole('button', { name: '2 people here, show all' })).toBeVisible();
    await page.reload();
    await expect(pointers).toHaveAttribute('aria-pressed', 'false');
    await moving.mouse.move(400, 400, { steps: 5 });
    await expect(names).toHaveCount(1);
  });

  test('ZUS-02 AK3: with a phone should find the switch for the pointers under "More"', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Pointers', aylin);
    await openBoardPage(mira, board);
    const page = await aylin.newPage();
    await ownPreferences(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await showBoard(page, board);
    const more = page.getByRole('banner').getByRole('button', { name: 'More', exact: true });
    await more.click();
    const view = page.getByRole('menuitem', { name: 'View', exact: true });
    const pointers = page.getByRole('menuitemcheckbox', { name: 'Show the pointers of others' });
    await view.click();
    await expect(pointers).toBeChecked();
    await pointers.click();
    await expect(more).toBeFocused();

    await more.click();
    await view.click();

    await expect(pointers).not.toBeChecked();
  });
}

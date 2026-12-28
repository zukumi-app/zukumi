import { expect } from '@playwright/test';
import {
  clickObject,
  drawFrame,
  objectOn,
  openBoardPage,
  statusLine,
  writeNotes,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { list, entry, actions, section, field, openList, moveInto } from '../support/outline.ts';

if (needsServer) {
  test('BAR-02 AK2: with somebody else deleting the entry in focus should go on with the next, at last with the heading', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Lost', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const other = await openBoardPage(aylin, board);
    await openList(page);
    await page.keyboard.press('Home');
    await expect(entry(page, 'Soup')).toBeFocused();

    await clickObject(other, 'Note, Straw: Soup');
    await other.keyboard.press('Delete');
    await expect(entry(page, 'Punch')).toBeFocused();
    await clickObject(other, 'Note, Straw: Punch');
    await other.keyboard.press('Delete');

    await expect(list(page).getByRole('heading', { name: 'List' })).toBeFocused();
  });

  test('BAR-02 AK2: with somebody else moving the entry in focus should keep the focus on it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Order', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const other = await openBoardPage(aylin, board);
    await openList(page);
    await page.keyboard.press('Home');

    await clickObject(other, 'Note, Straw: Soup');
    for (let step = 0; step < 40; step += 1) await other.keyboard.press('Shift+ArrowDown');

    await expect(list(page).locator('[data-entry]')).toHaveText([/Punch/, /Soup/]);
    await expect(entry(page, 'Soup')).toBeFocused();
  });

  test('BAR-02 AK1, ZUS-05 AK2: with the note deleted while writing should keep the text and delete nothing else', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Interrupted', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const other = await openBoardPage(aylin, board);
    await openList(page);
    await entry(page, 'Soup').press('F2');
    await page.keyboard.type(' of the day');
    await expect(objectOn(other, 'Note, Straw: Soup of the day')).toBeVisible();

    await clickObject(other, 'Note, Straw: Soup of the day');
    await other.keyboard.press('Delete');
    await expect(field(page)).toHaveCount(0);
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Delete');
    await page.keyboard.press(' ');

    await expect(list(page).getByRole('heading', { name: 'List' })).toBeFocused();
    await expect(statusLine(page, 'Something was not saved')).toBeVisible();
    await expect(entry(page, 'Punch')).toHaveAttribute('aria-pressed', 'false');
    await expect(objectOn(other, 'Note, Straw: Punch')).toBeVisible();
  });

  test('BAR-02 AK2: with the note moved past another one while writing should keep the text in one piece', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Past', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const other = await openBoardPage(aylin, board);
    await openList(page);
    await clickObject(other, 'Note, Straw: Soup');
    await entry(page, 'Soup').press('F2');
    await expect(field(page)).toBeFocused();

    const words = ' of the day with bread and butter for everybody who is here';
    await Promise.all([
      page.keyboard.type(words, { delay: 50 }),
      (async () => {
        for (let step = 0; step < 40; step += 1) await other.keyboard.press('Shift+ArrowDown');
      })(),
    ]);

    await expect(list(page).locator('[data-entry]').first()).toContainText('Punch');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveText(`Soup${words}`);
  });

  test('BAR-02 AK2: with the note moved into a frame while writing should go on where it is now', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Moved', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup');
    await drawFrame(page, { x: 200, y: 120, title: 'Menu' });
    const other = await openBoardPage(aylin, board);
    await openList(page);
    await openList(other);
    await entry(page, 'Soup').press('F2');
    await page.keyboard.type(' of');

    await entry(other, 'Soup').click();
    await moveInto(other, 'Menu');
    await expect(section(page, 'Menu').getByRole('textbox')).toBeFocused();
    await page.keyboard.type(' the day');

    await expect(section(other, 'Menu')).toContainText('Soup of the day');
  });

  test('BAR-02 AK1, WRK-07 AK2: with a vote running should give a vote and take it back', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Vote');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Soup', 'Punch');
    const response = await mira.request.post(`/api/boards/${board}/votes`, {
      data: {
        question: 'What comes first?',
        perPerson: 3,
        perObject: 1,
        guestsMayVote: false,
        frame: null,
        durationMs: null,
        endsAt: null,
      },
      headers: { origin: baseURL ?? '' },
    });
    expect(response.status()).toBe(201);
    await expect(page.getByRole('region', { name: 'Vote', exact: true })).toBeVisible();
    await openList(page);

    await entry(page, 'Soup').click();
    await actions(page, 'Note: Soup').getByRole('button', { name: 'Give a vote' }).click();
    await expect(entry(page, 'Soup')).toContainText('1 vote from you');
    await actions(page, 'Note: Soup')
      .getByRole('button', { name: 'Take a vote back' })
      .press('Enter');
    await expect(
      actions(page, 'Note: Soup').getByRole('button', { name: 'Take a vote back' }),
    ).toBeFocused();
    await entry(page, 'Soup').press('+');
    await expect(entry(page, 'Soup')).toContainText('1 vote from you');
    await entry(page, 'Soup').press('-');

    await expect(entry(page, 'Soup')).not.toContainText('vote from you');
  });
}

import { expect } from '@playwright/test';
import {
  centerOf,
  clickObject,
  expectAt,
  objectOn,
  openBoardPage,
  showBoard,
  statusLine,
  untilCaughtUp,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { chooseColor } from '../support/colors.ts';

if (needsServer) {
  test('BRD-02 AK1: with a new name entered in the header should rename the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Before'));

    const saved = page.waitForResponse((response) => response.request().method() === 'PATCH');
    await page.getByLabel('Name of the board').fill('After');
    await page.getByLabel('Name of the board').press('Enter');
    await saved;

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('After');
    await page.reload();
    await expect(page.getByLabel('Name of the board')).toHaveValue('After');
  });

  test('BRD-02 AK1: with a reload while a new name is entered should keep the name', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Before'));
    await page.getByLabel('Name of the board').fill('After');
    await expect(statusLine(page, 'Saving')).toBeVisible();
    await expect(statusLine(page, 'Saved')).toHaveCount(0);

    await page.reload();

    await expect(page.getByLabel('Name of the board')).toHaveValue('After');
    await expect(statusLine(page, 'Saved')).toBeVisible();
  });

  test('BRD-02 AK1: with one click on the name should replace it with what is typed', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Before'));

    await page.getByLabel('Name of the board').click();
    await page.keyboard.type('After');

    await expect(page.getByLabel('Name of the board')).toHaveValue('After');
  });

  test('BRD-02 AK1: with Escape while a new name is entered should keep the former one', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Before'));
    await page.getByLabel('Name of the board').fill('After');

    await page.getByLabel('Name of the board').press('Escape');

    await expect(page.getByLabel('Name of the board')).toHaveValue('Before');
    await expect(statusLine(page, 'Saved')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Name of the board')).toHaveValue('Before');
  });

  test('NOT-01 AK1, AK2: with a tool chosen and the board clicked should open an object there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    // Other tests choose shapes for the same account, and the last one chosen is kept.
    await ownPreferences(page, { toolDefaults: { shape: { variant: 'rectangle' } } });
    await showBoard(page, await createBoard(mira, baseURL, 'Tools'));

    await page.getByRole('button', { name: 'Shape', exact: true }).click();
    await page.mouse.click(300, 300);

    await expect(writingField(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expectAt(objectOn(page, /^(Rectangle|Ellipse|Diamond): empty$/), 300, 300);
  });

  test('ZFL-10 AK1: with a note dragged out of the toolbar should lie where it is dropped', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tools'));
    const from = await centerOf(page.getByRole('button', { name: 'Note', exact: true }));

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(400, 400, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.press('Escape');

    await expectAt(objectOn(page, 'Note, Straw: empty'), 400, 400);
  });

  test('ZUS-01 AK1: with a colour chosen in the bar should change it for everyone', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Colours', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    const other = await openBoardPage(aylin, board);

    await chooseColor(page.getByRole('toolbar', { name: 'Selected objects' }), 'Mint');

    await expect(objectOn(other, 'Note, Mint: Paint')).toBeVisible();
  });

  test('ZFL-13: with everything taken back should say that there is nothing to undo', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Undo');
    await writeNotes(await openBoardPage(mira, board), 'Earlier');
    const page = await openBoardPage(mira, board);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();

    await expect(page.getByText('Nothing to undo.')).toBeVisible();
    await expect(objectOn(page, 'Note, Straw: Earlier')).toBeVisible();
  });

  test('BAR-04 AK2: with F6 and arrow keys should reach every tool from the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keyboard'));
    await writeNotes(page, 'One');
    await page.getByRole('button', { name: 'Select', exact: true }).focus();

    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: 'Hand', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowRight');

    await expect(page.getByRole('button', { name: 'Note', exact: true })).toBeFocused();
    await page.keyboard.press('F6');
    await expect(page.getByRole('button', { name: 'Note', exact: true })).not.toBeFocused();
  });

  test('ZFL-05 AK4, BAR-03 AK1: with a target chosen in the dialog should move the note next to it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Move'));
    await writeNotes(page, 'One', 'Two', 'Three');

    await page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'More' })
      .click();
    await page.getByRole('menuitem', { name: 'Move to …' }).click();
    await page.getByRole('button', { name: 'Next to' }).click();
    await page.getByRole('option', { name: 'Note: One' }).click();
    await selectOption(page, 'Side', 'Below');
    await page.getByRole('button', { name: 'Move', exact: true }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    const one = await centerOf(objectOn(page, 'Note, Straw: One'));
    await expect
      .poll(async () => (await centerOf(objectOn(page, 'Note, Straw: Three'))).x)
      .toBeCloseTo(one.x, 0);
  });

  test('BAR-03 AK1: with a right click on a note should offer to delete it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Menu'));
    await writeNotes(page, 'One', 'Two');
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: One'));

    await page.mouse.click(x, y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete' }).click();

    await expect(objectOn(page, 'Note, Straw: One')).toHaveCount(0);
    await expect(objectOn(page, 'Note, Straw: Two')).toBeVisible();
  });

  test('ZFL-10 AK5: with Enter on a tool should place a note near the middle and open it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tools'));

    await page.getByRole('button', { name: 'Note', exact: true }).press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Placed');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: Placed')).toBeVisible();
  });

  test('ZFL-10 AK5: with Enter on the tool for text should open a text near the middle', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tools'));
    await writeNotes(page, 'One');

    await page.getByRole('button', { name: 'Text', exact: true }).press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Placed');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Text: Placed')).toBeInViewport();
  });

  test('ZUG-10 AK4: with the right lowered to view should take the tools away without reloading', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Reading', aylin);
    await writeNotes(await openBoardPage(mira, board), 'Read me');
    const page = await openBoardPage(aylin, board);

    await giveRight(mira, { baseURL, board, person: await idOf(aylin), right: 'view' });

    await expect(
      page.getByText('You can only view this board. Ask Mira Sandhoff for edit access.'),
    ).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toHaveCount(0);
    await clickObject(page, 'Note, Straw: Read me');
    await page.keyboard.type('x');
    await expect(writingField(page)).toHaveCount(0);
  });

  test('ZUG-10 AK3: with the access taken away should say so on the open board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Ending', aylin);
    const page = await aylin.newPage();
    await Promise.all([untilCaughtUp(page), showBoard(page, board)]);

    await mira.request.delete(`/api/boards/${board}/access/${await idOf(aylin)}`, {
      headers: { origin: baseURL ?? '' },
    });

    await expect(page.getByText('You no longer have access to this board.')).toBeVisible();
  });

  test('BAR-06 AK1: with a selected note in both schemes should meet the accessibility rules', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Accessible'));
    await writeNotes(page, 'One', 'Two');
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();

    await expectAccessible(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectAccessible(page);
  });

  test('BAR-06 AK3: with 400 % zoom at a width of 1280 px should fit without scrolling sideways', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(
      mira,
      await createBoard(mira, baseURL, 'A board with a rather long name'),
    );

    await page.setViewportSize({ width: 320, height: 640 });

    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeInViewport();
    expect(await overflow(page)).toBe(0);
  });

  test('BRD-03 AK2: with the first object of someone else should take the invitation away for good', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Invitation', aylin);
    const waiting = await openBoardPage(aylin, board);
    await expect(writingField(waiting)).toBeFocused();
    const page = await openBoardPage(mira, board);

    await writeNotes(page, 'First');
    await expect(objectOn(waiting, 'Note, Straw: First')).toBeVisible();
    await expect(writingField(waiting)).toHaveCount(0);
    await page.getByRole('button', { name: 'Delete' }).click();

    await expect(objectOn(waiting, /./)).toHaveCount(0);
    await expect(writingField(waiting)).toHaveCount(0);
  });

  test('BRD-03 AK1: with Tab pressed in the waiting note should lead on to the tools', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tab'));
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.press('Tab');

    await expect(page.getByRole('button', { name: 'Select', exact: true })).toBeFocused();
  });

  test('NOT-01 AK1: with a tool used on the waiting note should place the object there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Over the note'));
    await expect(writingField(page)).toBeFocused();
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: empty'));

    await page.getByRole('button', { name: 'Shape', exact: true }).click();
    // The panel with the shapes lies over the note until one is chosen.
    await page
      .getByRole('group', { name: 'All shapes' })
      .getByRole('button', { name: 'Rectangle', exact: true })
      .click();
    await page.mouse.click(x, y);
    await page.keyboard.type('Here');
    await page.keyboard.press('Escape');

    await expectAt(objectOn(page, /: Here$/), x, y);
    await expect(objectOn(page, 'Note, Straw: empty')).toHaveCount(0);
  });

  test('BRD-02 AK1: with the name in use while the board opens should not take the focus away', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const board = await createBoard(mira, baseURL, 'Before');
    let release = (): void => undefined;
    const isTyping = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The name can be used before the content has arrived.
    await page.route('**/document', async (route) => {
      await isTyping;
      await route.continue();
    });
    await page.goto(`/boards/${board}`);
    await page.getByLabel('Name of the board').focus();

    release();
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible({ timeout: 15_000 });
    await expect(objectOn(page, 'Note, Straw: empty')).toHaveCount(1);

    await expect(page.getByLabel('Name of the board')).toBeFocused();
  });

  test('BRD-01 AK1: with a board only opened should offer to continue there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const name = `Only seen ${crypto.randomUUID().slice(0, 8)}`;
    const board = await createBoard(mira, baseURL, name);
    // Nobody goes on with a board that nobody has put anything on.
    await writeNotes(await openBoardPage(mira, board), 'Seen');
    const page = await mira.newPage();
    const visit = page.waitForResponse((response) => response.url().endsWith('/visit'));
    await showBoard(page, board);
    await expect(objectOn(page, /^Note, Straw: Seen/)).toBeVisible();
    await visit;

    await page.getByRole('link', { name: 'To the overview' }).click();

    const card = page.getByRole('region', { name: 'Continue' }).getByRole('article');
    await expect(card).toContainText(name);
    await expect(card).not.toContainText('New for you');
  });
}

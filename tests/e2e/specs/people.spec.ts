import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  askWhoTakesCare,
  chooseWithin,
  clickObject,
  drawFrame,
  fixChance,
  inBoardMenu,
  objectOn,
  openBoardPage,
  settledCenterOf,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createAssigningBoard, createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

type SignIn = (person: 'mira' | 'aylin') => Promise<BrowserContext>;

const panel = (page: Page): Locator => page.getByRole('complementary', { name: 'People' });
const plan = (page: Page): Locator => page.getByRole('dialog', { name: 'Place people' });
const figure = (page: Page, name: string): Locator =>
  objectOn(page, new RegExp(`^Figure of ${name}`));

/** Two people on a board with one note, the first with the list of people open. */
async function openTogether(
  signIn: SignIn,
  baseURL: string | undefined,
): Promise<{ host: Page; other: Page }> {
  const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
  const board = await createAssigningBoard(mira, baseURL, 'Figures', aylin);
  const host = await openBoardPage(mira, board);
  await writeNotes(host, 'Paint');
  const other = await openBoardPage(aylin, board);
  await host.getByRole('button', { name: '2 people here, show all' }).click();
  await expect(panel(host)).toBeVisible();
  return { host, other };
}

async function choose(page: Page, person: string, action: string): Promise<void> {
  await panel(page)
    .getByRole('button', { name: `More for ${person}` })
    .click();
  await page.getByRole('menuitem', { name: action }).click();
}

/** Drags one of two figures from the header to a point of the page. The own one comes first. */
async function dragPerson(
  page: Page,
  x: number,
  y: number,
  who: 'own' | 'other' = 'other',
): Promise<void> {
  const box = await page.getByRole('button', { name: '2 people here, show all' }).boundingBox();
  if (box === null) throw new Error('Nobody is here');
  const fromEdge = 14;
  await page.mouse.move(
    who === 'own' ? box.x + fromEdge : box.x + box.width - fromEdge,
    box.y + box.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.up();
}

/** Where a note names who takes care of it. */
async function nameOn(note: Locator): Promise<{ x: number; y: number }> {
  await settledCenterOf(note);
  const box = await note.boundingBox();
  if (box === null) throw new Error('The note is not visible');
  return { x: box.x + box.width * 0.85, y: box.y + box.height * 0.94 };
}

/** The row of figures to choose from. */
const row = (page: Page): Locator => page.getByRole('dialog', { name: 'Assigned to' });

if (needsServer) {
  test('WRK-10 AK4: with nobody else on the board should offer to invite others', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Alone'));
    await page.getByRole('button', { name: '1 person here, show all' }).click();
    await expect(panel(page).getByText('You are still alone here.')).toBeVisible();
    await expectAccessible(page);

    await panel(page).getByRole('button', { name: 'Invite' }).click();

    await expect(page.getByRole('dialog', { name: /^Share/ })).toBeVisible();
  });

  test('WRK-09 AK1: with a person dragged onto free space should put one figure there for everybody', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL);

    await dragPerson(host, 240, 300);
    await expect(figure(other, 'Aylin Torun')).toHaveCount(1);
    await dragPerson(host, 240, 500);

    await expect(figure(host, 'Aylin Torun')).toHaveCount(1);
    await expect
      .poll(async () => (await settledCenterOf(figure(host, 'Aylin Torun'))).y)
      .toBeCloseTo(500, -1);
  });

  test('WRK-09 AK1: with a person dragged onto a note should put them in charge of it', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL);
    const { x, y } = await settledCenterOf(objectOn(host, /^Note, Straw: Paint/));

    await dragPerson(host, x, y);

    await expect(objectOn(other, /Paint.*taken care of by Aylin Torun/)).toBeVisible();
    await expect(figure(other, 'Aylin Torun')).toHaveCount(0);
  });

  test('WRK-09 AK6, BAR-03 AK1: with menu and keyboard should do the same without dragging', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await openTogether(signIn, baseURL);
    await clickObject(host, /^Note, Straw: Paint/);

    await choose(host, 'Aylin Torun', 'Give “Paint” to this person');
    await expect(objectOn(host, /taken care of by Aylin Torun/)).toBeVisible();
    await panel(host).getByRole('button', { name: 'More for Aylin Torun' }).focus();
    await host.keyboard.press('Enter');
    await expect(host.getByRole('menuitem', { name: 'Put on the board' })).toBeFocused();
    await host.keyboard.press('Enter');

    await expect(figure(host, 'Aylin Torun')).toHaveCount(1);
  });

  test('WRK-09 AK7: with a click on the name of a note should take the person off without writing', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL);
    const note = objectOn(host, /^Note, Straw: Paint/);
    const { x, y } = await settledCenterOf(note);
    await dragPerson(host, x, y);
    await expect(objectOn(host, /taken care of by Aylin Torun/)).toBeVisible();
    await host.keyboard.press('Escape');
    const name = await nameOn(note);

    await host.mouse.click(name.x, name.y);
    await expect(row(host).getByRole('button')).toHaveText(['Me', 'Aylin', 'Nobody']);
    await expect(writingField(host)).toHaveCount(0);
    await expectAccessible(host, true);
    await row(host).getByRole('button', { name: 'Aylin Torun', pressed: true }).click();
    await expect(row(host)).toHaveCount(0);

    await expect(objectOn(other, /taken care of/)).toHaveCount(0);
  });

  test('WRK-09 AK8: with the name pulled off a note should leave it to nobody, and undo should bring it back', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await openTogether(signIn, baseURL);
    const note = objectOn(host, /^Note, Straw: Paint/);
    const { x, y } = await settledCenterOf(note);
    await dragPerson(host, x, y);
    await expect(objectOn(host, /taken care of by Aylin Torun/)).toBeVisible();
    const name = await nameOn(note);

    await host.mouse.move(name.x, name.y);
    await host.mouse.down();
    await host.mouse.move(240, 500, { steps: 10 });
    await host.mouse.up();

    await expect(objectOn(host, /taken care of/)).toHaveCount(0);
    await expect(figure(host, 'Aylin Torun')).toHaveCount(0);
    expect(await settledCenterOf(note)).toEqual({ x, y });
    await host.keyboard.press('ControlOrMeta+z');
    await expect(objectOn(host, /taken care of by Aylin Torun/)).toBeVisible();
  });

  test('WRK-09 AK8: with the name pulled onto another note should change both at once and take it back in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createAssigningBoard(mira, baseURL, 'Hand over'));
    await writeNotes(page, 'Paint', 'Brush');
    const [paint, brush] = [objectOn(page, /: Paint\b/), objectOn(page, /: Brush\b/)];
    await clickObject(page, /: Paint\b/);
    await page.keyboard.press('ControlOrMeta+Shift+m');
    await expect(paint).toHaveAccessibleName(/taken care of by Mira Sandhoff/);
    const name = await nameOn(paint);
    const goal = await settledCenterOf(brush);

    await page.mouse.move(name.x, name.y);
    await page.mouse.down();
    await page.mouse.move(goal.x, goal.y, { steps: 10 });
    await page.mouse.up();

    await expect(brush).toHaveAccessibleName(/taken care of by Mira Sandhoff/);
    await expect(paint).not.toHaveAccessibleName(/taken care of/);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(paint).toHaveAccessibleName(/taken care of by Mira Sandhoff/);
    await expect(brush).not.toHaveAccessibleName(/taken care of/);
  });

  test('NOT-08 AK4: with the pointer over the short name should show the whole one, and not beside it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createAssigningBoard(mira, baseURL, 'Whole name'));
    await writeNotes(page, 'Paint');
    await page.keyboard.press('ControlOrMeta+Shift+m');
    const note = objectOn(page, /taken care of by Mira Sandhoff/);
    const name = await nameOn(note);
    const tooltip = page.locator('[data-area=canvas] [title="Mira Sandhoff"]');

    await page.mouse.move(name.x, name.y);

    await expect(tooltip).toHaveCount(1);
    const { x, y } = await settledCenterOf(note);
    await page.mouse.move(x, y);
    await expect(tooltip).toHaveCount(0);
  });

  test('WRK-09 AK9: with the own figure dragged onto a note should put oneself in charge of it', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await openTogether(signIn, baseURL);
    const { x, y } = await settledCenterOf(objectOn(host, /^Note, Straw: Paint/));

    await dragPerson(host, x, y, 'own');

    await expect(objectOn(host, /taken care of by Mira Sandhoff/)).toBeVisible();
  });

  test('OBJ-09 AK3: with several notes selected should assign them from the menu in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createAssigningBoard(mira, baseURL, 'Several'));
    await writeNotes(page, 'Paint', 'Brush');
    await page.keyboard.press('ControlOrMeta+a');
    await askWhoTakesCare(page);

    await row(page).getByRole('button', { name: 'Me, Mira Sandhoff' }).click();

    const mine = objectOn(page, /taken care of by Mira Sandhoff/);
    await expect(mine).toHaveCount(2);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(mine).toHaveCount(0);
  });

  test('OBJ-09 AK3: with only some notes assigned should say so and let a click on nobody free all', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createAssigningBoard(mira, baseURL, 'Mixed'));
    await writeNotes(page, 'Paint', 'Brush');
    await clickObject(page, /: Paint\b/);
    await page.keyboard.press('ControlOrMeta+Shift+m');
    await expect(objectOn(page, /taken care of/)).toHaveCount(1);
    await page.keyboard.press('ControlOrMeta+a');
    await askWhoTakesCare(page);
    await expect(row(page).getByText('Mixed')).toBeVisible();

    await row(page).getByRole('button', { name: 'Nobody' }).click();

    await expect(objectOn(page, /taken care of/)).toHaveCount(0);
  });

  test('OBJ-09 AK3: with assigning turned on should offer it in the menu, but not in the bar', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createAssigningBoard(mira, baseURL, 'Menu'));
    await writeNotes(page, 'Paint');
    const { x, y } = await settledCenterOf(objectOn(page, /: Paint\b/));

    await page.mouse.click(x, y, { button: 'right' });

    const entry = page.getByRole('menuitem', { name: 'Assigned to', exact: true });
    await expect(entry).toBeVisible();
    await expect(
      page
        .getByRole('toolbar', { name: 'Selected objects' })
        .getByRole('button', { name: 'Delete' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Assigned to' })).toHaveCount(0);
    await chooseWithin(page, 'Assigned to', 'Assign to …');
    await row(page).getByRole('button', { name: 'Me, Mira Sandhoff' }).click();
    await expect(objectOn(page, /taken care of by Mira Sandhoff/)).toBeVisible();
  });

  test('OBJ-09 AK3: with a touch screen should assign from the menu behind "More"', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createAssigningBoard(mira, baseURL, 'Fingers');
    await writeNotes(await openBoardPage(mira, board), 'Paint');
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 844 },
    });
    const page = await openBoardPage(phone, board);
    const { x, y } = await settledCenterOf(objectOn(page, /: Paint\b/));
    await page.touchscreen.tap(x, y);

    await page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'More', exact: true })
      .tap();
    const entry = page.getByRole('menuitem', { name: 'Assigned to', exact: true });
    // A tap by the test tool leaves Firefox no time between focus and click, unlike a finger.
    await entry.focus();
    await entry.tap();
    await page.getByRole('menuitem', { name: 'Assign to …' }).tap();
    await row(page).getByRole('button', { name: 'Me, Mira Sandhoff' }).tap();

    await expect(objectOn(page, /taken care of by Mira Sandhoff/)).toBeVisible();
    await phone.close();
  });

  test('WRK-09 AK6, AK7: with the keyboard alone should assign a note and take it back', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createAssigningBoard(mira, baseURL, 'Keys'));
    await writeNotes(page, 'Paint');
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Assigned to', exact: true }).press('Enter');
    await page.getByRole('menuitem', { name: 'Assign to …' }).focus();
    await page.keyboard.press('Enter');
    await expect(row(page).getByRole('button', { name: 'Me, Mira Sandhoff' })).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(objectOn(page, /taken care of by Mira Sandhoff/)).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Shift+m');

    await expect(objectOn(page, /taken care of/)).toHaveCount(0);
  });

  test('WRK-09 AK6: with a frame chosen from the menu should put the figure into it', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await openTogether(signIn, baseURL);
    await drawFrame(host, { x: 60, y: 420, title: 'Kitchen' });

    await choose(host, 'Aylin Torun', 'Put into the frame “Kitchen”');

    const { x, y } = await settledCenterOf(figure(host, 'Aylin Torun'));
    const frame = await objectOn(host, 'Frame: Kitchen').boundingBox();
    if (frame === null) throw new Error('The frame is not visible');
    expect(x > frame.x && x < frame.x + frame.width).toBe(true);
    expect(y > frame.y && y < frame.y + frame.height).toBe(true);
  });

  test('WRK-09 AK3: with somebody gone should keep their figure', async ({ signIn, baseURL }) => {
    const { host, other } = await openTogether(signIn, baseURL);
    await choose(host, 'Aylin Torun', 'Put on the board');
    await expect(figure(host, 'Aylin Torun')).toHaveCount(1);

    await other.close();

    await expect(host.getByText('You are still alone here.')).toBeVisible();
    await expect(figure(host, 'Aylin Torun')).toHaveCount(1);
  });

  test('WRK-10 AK1, AK2: with groups by chance should show them first and create them on request', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL);
    await panel(host).getByRole('button', { name: 'Groups and frames' }).click();
    await plan(host).getByRole('radio', { name: 'Groups by chance' }).click();
    await expect(plan(host).getByText('Group 2', { exact: true })).toBeVisible();
    await expectAccessible(host);
    await plan(host).getByRole('button', { name: 'Shuffle again' }).click();
    await expect(objectOn(other, /^Frame/)).toHaveCount(0);

    await plan(host).getByRole('button', { name: 'Apply' }).click();
    // The groups arrive together. Only what is in view stands in the page.
    await expect(objectOn(other, /^Frame/).first()).toBeVisible();
    await other.getByRole('button', { name: 'Show everything' }).click();

    await expect(objectOn(other, /^Frame/)).toHaveCount(2);
    await expect(objectOn(other, /^Figure of/)).toHaveCount(2);
    await host.getByRole('button', { name: 'Undo' }).click();
    await expect(objectOn(other, /^(Frame|Figure of)/)).toHaveCount(0);
  });

  test('WRK-10 AK2: with groups shuffled again should put the people into other groups', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await openTogether(signIn, baseURL);
    await fixChance(host, 1);
    await panel(host).getByRole('button', { name: 'Groups and frames' }).click();
    await plan(host).getByRole('radio', { name: 'Groups by chance' }).click();
    const members = plan(host).getByRole('definition');
    await expect(members).toHaveCount(2);
    const before = await members.allInnerTexts();
    await fixChance(host, 0);

    await plan(host).getByRole('button', { name: 'Shuffle again' }).click();

    await expect(members).toHaveText(before.toReversed());
  });

  test('WRK-10 AK1: with everybody put onto the board should show a figure for each to all', async ({
    signIn,
    baseURL,
  }) => {
    const { host, other } = await openTogether(signIn, baseURL);
    await panel(host).getByRole('button', { name: 'Groups and frames' }).click();
    await expect(plan(host).getByRole('radio', { name: 'Everybody onto the board' })).toBeChecked();

    await plan(host).getByRole('button', { name: 'Apply' }).click();

    await expect(objectOn(host, /^Figure of/)).toHaveCount(2);
    await expect(objectOn(other, /^Figure of/)).toHaveCount(2);
  });

  test('WRK-10 AK1: with frames on the board should spread everybody over them', async ({
    signIn,
    baseURL,
  }) => {
    const { host } = await openTogether(signIn, baseURL);
    await drawFrame(host, { x: 60, y: 420, title: 'Kitchen' });
    await panel(host).getByRole('button', { name: 'Groups and frames' }).click();
    await plan(host).getByRole('radio', { name: 'Spread over the frames' }).click();

    await plan(host).getByRole('button', { name: 'Apply' }).click();

    await expect(objectOn(host, /^Figure of/)).toHaveCount(2);
  });

  test('WRK-09: with 390 pixels should show the people within reach', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Small'));
    await page.setViewportSize({ width: 390, height: 844 });

    await (await inBoardMenu(page, 'People on this board')).click();

    await expect(panel(page)).toBeVisible();
    expect(await overflow(page)).toBe(0);
    await expectAccessible(page);
  });
}

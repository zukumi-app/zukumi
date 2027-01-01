import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  askWhoTakesCare,
  clickObject,
  drawFrame,
  objectOn,
  openBoardPage,
  settledCenterOf,
  showBoard,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { inventPeople } from '../crowd.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { putComment, words } from '../support/comments.ts';
import { showEverything } from '../support/narrow.ts';

type SignIn = (person: DemoKey) => Promise<BrowserContext>;

const row = (page: Page): Locator => page.getByRole('dialog', { name: 'Assigned to' });
const search = (page: Page): Locator => row(page).getByRole('combobox', { name: 'Search by name' });
const panel = (page: Page): Locator => page.getByRole('complementary', { name: 'People' });
const givenTo = (page: Page, name: string): Locator =>
  objectOn(page, new RegExp(`assigned to ${name}`));

/** A board with two notes that Aylin can work on as well, and many others who only seem to be there. */
async function openCrowded(
  signIn: SignIn,
  baseURL: string | undefined,
  crowd: { here: number; away: number },
  name = 'Crowded',
): Promise<Page> {
  const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
  const board = await createBoard(mira, baseURL, name, aylin);
  const page = await mira.newPage();
  await inventPeople(page, board, crowd);
  await showBoard(page, board);
  await writeNotes(page, 'Paint', 'Brush');
  return page;
}

async function openRow(page: Page): Promise<void> {
  await clickObject(page, /: Paint\b/);
  await askWhoTakesCare(page);
  await expect(row(page)).toBeVisible();
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function boxOf(part: Locator): Promise<Box> {
  const box = await part.boundingBox();
  if (box === null) throw new Error('This is not shown');
  return box;
}

const areApart = (one: Box, other: Box): boolean =>
  one.x + one.width <= other.x ||
  other.x + other.width <= one.x ||
  one.y + one.height <= other.y ||
  other.y + other.height <= one.y;

const isWithin = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

/** The number at the button for the menu of the board, by what it says to a screen reader. */
const badge = (page: Page, label: string): Locator =>
  page
    .getByRole('banner')
    .getByText(label, { exact: true })
    .filter({ visible: true })
    .locator('..');

if (needsServer) {
  test('OBJ-09 AK6: with 100 people should keep the row short and find somebody by typing at once', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openCrowded(signIn, baseURL, { here: 24, away: 75 });
    await openRow(page);
    await expect(row(page).getByRole('button')).toHaveCount(10);
    await expect(row(page).getByRole('button').first()).toHaveText('Me');
    await expectAccessible(page, true);

    await page.keyboard.type('torun', { delay: 0 });
    await expect(search(page)).toHaveValue('torun');
    await expect(row(page).getByRole('status').filter({ hasText: /./ })).toHaveText(
      '1 person found',
    );
    await expectAccessible(page, true);
    await page.keyboard.press('Enter');

    await expect(givenTo(page, 'Aylin Torun')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(row(page)).toHaveCount(0);
    await openRow(page);
    await expect(
      row(page).getByRole('button', { name: 'Aylin Torun', pressed: true }),
    ).toBeVisible();
  });

  test('OBJ-09 AK6, WRK-09 AK9: with eight people should show all of them in the same order everywhere', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openCrowded(signIn, baseURL, { here: 6, away: 0 });
    await openRow(page);

    const names = await row(page).getByRole('button').allInnerTexts();

    // Aylin has access without being here, and Nobody comes last.
    expect(names).toHaveLength(9);
    expect([names.at(0), names.at(-1)]).toEqual(['Me', 'Nobody']);
    expect(names.slice(1, -1)).toEqual(names.slice(1, -1).toSorted());
    await expect(
      page.getByRole('button', { name: /^You: 7 people here/ }).locator('svg'),
    ).toHaveCount(7);
    await expectAccessible(page, true);
  });

  test('WRK-09 AK9: with a narrower page should show fewer figures and keep the name of the board', async ({
    signIn,
    baseURL,
  }) => {
    const crowd = { here: 7, away: 0 };
    const page = await openCrowded(signIn, baseURL, crowd, 'Winter party in the yard');
    const header = page.getByRole('button', { name: /8 people here, show all$/ });
    await expect(header.locator('svg')).toHaveCount(8);

    await page.setViewportSize({ width: 820, height: 844 });

    await expect(header).toHaveAccessibleName(/^You \+\d, 8 people here/);
    const name = await page.getByLabel('Name of the board').boundingBox();
    expect(name?.width).toBeGreaterThanOrEqual(160);
    expect(await overflow(page)).toBe(0);
  });

  test('OBJ-09 AK3: with 40 notes, shapes, connectors and frames selected should assign and free all that can have a person', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Mixed'));
    await writeNotes(page, 'Paint');
    await page.keyboard.press('ControlOrMeta+ArrowRight');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Brush');
    await page.keyboard.press('Escape');
    await drawFrame(page, { x: 200, y: 420, title: 'Kitchen' });
    await page.keyboard.press('Escape');
    await page.keyboard.press('r');
    await page.mouse.click(700, 520);
    await page.keyboard.type('Wall');
    await page.keyboard.press('Escape');
    // Two notes, a connector, a frame and a shape, three times doubled.
    const selected = page.locator('[role=group][aria-current=true]');
    for (let count = 5; count < 40; count *= 2) {
      await page.keyboard.press('ControlOrMeta+a');
      await expect(selected).toHaveCount(count);
      await page.keyboard.press('ControlOrMeta+d');
      await expect
        .poll(async () => {
          await page.getByRole('button', { name: 'Show everything' }).click();
          return page.locator('[data-area=canvas] [role=group]').count();
        })
        .toBe(count * 2);
    }
    await page.keyboard.press('ControlOrMeta+a');
    await askWhoTakesCare(page);

    await row(page).getByRole('button', { name: 'Me, Mira Sandhoff' }).click();

    await expect(givenTo(page, 'Mira Sandhoff')).toHaveCount(24);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(givenTo(page, 'Mira Sandhoff')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(givenTo(page, 'Mira Sandhoff')).toHaveCount(24);
    await page.keyboard.press('ControlOrMeta+a');
    await askWhoTakesCare(page);
    await row(page).getByRole('button', { name: 'Nobody' }).click();
    await expect(givenTo(page, 'Mira Sandhoff')).toHaveCount(0);
  });

  test('OBJ-09 AK6: with all people opened should list who is here first and move with the arrow keys', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openCrowded(signIn, baseURL, { here: 24, away: 75 });
    await openRow(page);

    await row(page).getByRole('button', { name: 'Show everyone …' }).click();

    await expect(search(page)).toBeFocused();
    const options = row(page).getByRole('option');
    await expect(options.nth(0)).toHaveText('Nobody');
    await expect(options.nth(1)).toHaveText('Mira Sandhoff (me)');
    await expect(
      row(page).getByRole('group', { name: 'Here now' }).getByRole('option'),
    ).toHaveCount(25);
    await expect(
      row(page).getByRole('group', { name: 'Others with access' }).getByRole('option'),
    ).toHaveCount(76);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(givenTo(page, 'Mira Sandhoff')).toHaveCount(1);
  });

  test('OBJ-09 AK5: with Shift held should keep the person for further notes until Escape', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openCrowded(signIn, baseURL, { here: 0, away: 0 });
    await openRow(page);
    await row(page)
      .getByRole('button', { name: 'Aylin Torun' })
      .click({ modifiers: ['Shift'] });
    await expect(
      page.getByText('Click the notes, cards and shapes to assign to Aylin Torun.'),
    ).toBeVisible();
    await expectAccessible(page);

    await clickObject(page, /: Brush\b/);

    await expect(givenTo(page, 'Aylin Torun')).toHaveCount(2);
    await expect(page.locator('[role="group"][aria-current="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByText('Click the notes, cards and shapes')).toHaveCount(0);
    await clickObject(page, /: Brush\b/);
    await expect(page.locator('[role="group"][aria-current="true"]')).toHaveCount(1);
  });

  test('WRK-09 AK9: with 25 people should show seven figures and lead to a list to search and drag from', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openCrowded(signIn, baseURL, { here: 24, away: 75 });
    const header = page.getByRole('button', { name: 'You +18, 25 people here, show all' });
    await expect(header.locator('svg')).toHaveCount(7);
    await header.click();
    await expect(panel(page)).toBeVisible();
    await expectAccessible(page);
    await panel(page).getByRole('searchbox', { name: 'Search by name' }).fill('aylin');
    const entry = panel(page).getByRole('listitem').filter({ hasText: 'Aylin Torun' });
    await expect(panel(page).getByRole('listitem')).toHaveCount(1);
    const note = await settledCenterOf(objectOn(page, /: Paint\b/));
    const figure = await entry.locator('svg').first().boundingBox();
    if (figure === null) throw new Error('The figure is not visible');

    await page.mouse.move(figure.x + figure.width / 2, figure.y + figure.height / 2);
    await page.mouse.down();
    await page.mouse.move(note.x, note.y, { steps: 10 });
    await page.mouse.up();

    await expect(givenTo(page, 'Aylin Torun')).toHaveCount(1);
    await expect(entry).toContainText('Assigned objects: 1');
  });

  test('WRK-09 AK9: with the list of people open should begin with oneself, then who is here, then all others, and count what they have', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openCrowded(signIn, baseURL, { here: 24, away: 75 });
    await openRow(page);
    await page.keyboard.type('torun');
    await page.keyboard.press('Enter');
    // The choice stays open for further people.
    await page.keyboard.press('Escape');
    await expect(row(page)).toHaveCount(0);
    await page.keyboard.press('r');
    await page.mouse.click(240, 560);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+Shift+m');
    await expect(givenTo(page, 'Mira Sandhoff')).toHaveCount(1);

    await page.getByRole('button', { name: /25 people here, show all$/ }).click();

    await expect(panel(page).getByRole('list')).toHaveCount(2);
    const [here, others] = [
      panel(page).getByRole('list').nth(0),
      panel(page).getByRole('list').nth(1),
    ];
    await expect(here).toHaveAccessibleName('People on this board');
    await expect(others).toHaveAccessibleName('Others with access');
    await expect(here.getByRole('listitem')).toHaveCount(25);
    await expect(here.getByRole('listitem').first()).toContainText('Mira Sandhoff (you)');
    // The one thing that is hers is a shape.
    await expect(here.getByRole('listitem').first()).toContainText('Assigned objects: 1');
    await expect(others.getByRole('listitem')).toHaveCount(76);
    await expect(others.getByRole('listitem').filter({ hasText: 'Aylin Torun' })).toContainText(
      'Assigned objects: 1',
    );
  });

  test('OBJ-09 AK6: with 390 pixels and 100 people should keep everything within the page', async ({
    signIn,
    baseURL,
  }) => {
    const page = await openCrowded(signIn, baseURL, { here: 24, away: 75 });
    await page.setViewportSize({ width: 390, height: 844 });
    await showEverything(page);
    await openRow(page);

    await row(page).getByRole('button', { name: 'Show everyone …' }).click();

    const box = await row(page).boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(844);
    expect(await overflow(page)).toBe(0);
  });

  test('WRK-09: with 390 pixels should say in the menu of the board what the numbers at its button count', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Crowded', aylin);
    for (let count = 0; count < 12; count += 1)
      await putComment(aylin, baseURL, board, [words('Is Saturday fine?')]);
    const page = await mira.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await inventPeople(page, board, { here: 24, away: 0 });
    await showBoard(page, board);
    const header = page.getByRole('banner');
    const [unread, people] = [badge(page, '12 unread'), badge(page, '24 more people here')];
    await expect(unread).toBeVisible();
    await expect(people).toBeVisible();

    for (const direction of ['ltr', 'rtl']) {
      await page.evaluate((dir) => {
        document.documentElement.dir = dir;
      }, direction);
      const [top, bottom] = [await boxOf(unread), await boxOf(people)];
      const [whole, account] = [
        await boxOf(header),
        await boxOf(header.getByRole('button', { name: /Mira Sandhoff/ })),
      ];
      expect(areApart(top, bottom)).toBe(true);
      expect([top, bottom].map((box) => isWithin(box, whole))).toEqual([true, true]);
      expect([top, bottom].map((box) => areApart(box, account))).toEqual([true, true]);
    }

    await header.getByRole('button', { name: 'More', exact: true }).click();
    const entry = (name: RegExp): Locator => page.getByRole('menuitem', { name });
    await expect(entry(/^People on this board/)).toContainText('24 more people here');
    await expect(entry(/^Comments/)).toContainText('12 unread');
  });
}

import { expect, type Locator, type Page } from '@playwright/test';
import {
  chooseWithin,
  centerOf,
  drawFrame,
  leaveFirstNote,
  objectOn,
  openBoardPage,
  writeNotes,
  writingField,
  settledCenterOf,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, refusedInFirefox, test } from '../real-server.ts';
import { toggleInView } from '../support/view-menu.ts';

const list = (page: Page): Locator => page.getByRole('region', { name: 'Frames' });
const entries = (page: Page): Locator => list(page).getByRole('listitem');
const openList = (page: Page): Promise<void> => toggleInView(page, 'Frames');

/** What the page copies, as not every browser lets a test read the clipboard. */
async function clipboardOf(page: Page): Promise<() => string> {
  let copied = '';
  await page.exposeFunction('keepCopy', (text: string) => {
    copied = text;
  });
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'write', {
      value: async ([item]: ClipboardItem[]) => {
        const content = await item?.getType('text/plain');
        await keepCopy((await content?.text()) ?? '');
      },
    });
  });
  return () => copied;
}

async function chooseFromMenu(
  page: Page,
  object: string,
  submenu: 'Arrange' | 'Edit',
  entry: string,
): Promise<void> {
  const { x, y } = await settledCenterOf(objectOn(page, object));
  await page.mouse.click(x, y, { button: 'right' });
  await chooseWithin(page, submenu, entry);
}

test('OBJ-05, ZFL-05 AK2: with an older note laid on free space in a frame drawn around another one should keep it there, also after a reload', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Frames'));
  await writeNotes(page, 'Older', 'Newer');
  await page.keyboard.press('Escape');
  const newer = await settledCenterOf(objectOn(page, 'Note, Straw: Newer'));
  await drawFrame(
    page,
    { x: newer.x - 130, y: newer.y - 130, title: 'Around' },
    { width: 260, height: 480 },
  );
  await page.keyboard.press('Escape');
  const older = await settledCenterOf(objectOn(page, 'Note, Straw: Older'));

  await page.mouse.move(older.x, older.y);
  await page.mouse.down();
  await page.mouse.move(newer.x - 40, newer.y + 180, { steps: 6 });
  await page.mouse.move(newer.x, newer.y + 230, { steps: 6 });
  await page.mouse.up();
  // The pointer goes on without the note.
  await page.mouse.move(older.x, older.y - 150, { steps: 6 });

  const near = async (): Promise<number> => {
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: Older'));
    const frame = await centerOf(objectOn(page, 'Frame: Around'));
    return Math.hypot(x - frame.x, y - frame.y - 120);
  };
  await expect.poll(near).toBeLessThan(40);
  await expect(page.getByRole('banner').getByText('Saved', { exact: true }).first()).toBeAttached();
  await page.reload();
  await expect(objectOn(page, 'Note, Straw: Older')).toBeVisible();
  await expect.poll(near).toBeLessThan(40);
});

test('OBJ-05 AK2: with a click in the list should lead to the frame', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Frames'));
  await writeNotes(page, 'One');
  await drawFrame(page, { x: 200, y: 120, title: 'First' });
  await drawFrame(page, { x: 200, y: 420, title: 'Second' });

  await openList(page);
  await expect(entries(page)).toHaveText([/First/, /Second/]);
  await expectAccessible(page);
  await entries(page)
    .nth(1)
    .getByRole('button', { name: /Second/ })
    .first()
    .click();

  await expect(entries(page).nth(1).locator('[aria-current="true"]')).toBeVisible();
  await expect
    .poll(async () => (await objectOn(page, 'Frame: Second').boundingBox())?.width)
    .toBeGreaterThan(300);
});

test('OBJ-05 AK5: with signs for a list and Enter in a title should stay one line and end the writing', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Frames'));
  await leaveFirstNote(page);
  await drawFrame(page, { x: 200, y: 200, title: 'Plan' });
  await page.keyboard.press('Enter');
  await expect(writingField(page)).toBeFocused();
  const tools = page.getByRole('toolbar', { name: 'Text formatting' });
  await expect(tools.getByRole('button', { name: 'Bold' })).toBeVisible();
  await expect(tools.getByRole('button', { name: 'List' })).toHaveCount(0);

  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('1. Wood');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type(' and glue');
  await page.keyboard.press('Enter');

  await expect(writingField(page)).toHaveCount(0);
  await expect(objectOn(page, 'Frame: 1. Wood and glue')).toBeVisible();
});

test('OBJ-05 AK2: with a note in a frame should show it in the small picture of the list', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Pictures'));
  await writeNotes(page, 'One');
  await chooseFromMenu(page, 'Note, Straw: One', 'Arrange', 'Frame around selection');
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Full');
  await page.keyboard.press('Escape');
  await drawFrame(page, { x: 60, y: 120, title: 'Empty' });

  await openList(page);

  const noteIn = (title: RegExp): Locator =>
    entries(page).filter({ hasText: title }).locator('svg [style*="note-straw"]');
  await expect(noteIn(/Full/)).toBeVisible();
  await expect(noteIn(/Empty/)).toHaveCount(0);
});

test('OBJ-05: with the frame tool chosen should mark where it is found', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Frame tool'));
  await leaveFirstNote(page);
  const tools = page.getByRole('toolbar', { name: 'Tools' });
  const frame = tools.getByRole('button', { name: 'Frame', exact: true });
  await expect(frame).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('f');

  await expect(frame).toHaveAttribute('aria-pressed', 'true');
  await expect(tools.getByRole('button', { name: 'Insert more' })).toHaveAttribute(
    'aria-current',
    'false',
  );
});

test('OBJ-05 AK2: with a frame dragged in the list should change the order for everybody', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Order');
  const page = await openBoardPage(mira, board);
  await writeNotes(page, 'One');
  await drawFrame(page, { x: 200, y: 120, title: 'First' });
  await drawFrame(page, { x: 200, y: 420, title: 'Second' });
  const other = await openBoardPage(mira, board);
  await openList(other);
  await openList(page);
  const from = await centerOf(entries(page).nth(1).getByText('Second'));
  const to = await entries(page).nth(0).boundingBox();

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y - 20, { steps: 4 });
  await page.mouse.move(from.x, (to?.y ?? 0) + 5, { steps: 4 });
  await page.mouse.up();

  await expect(entries(page)).toHaveText([/Second/, /First/]);
  await expect(entries(other)).toHaveText([/Second/, /First/]);
});

test('OBJ-05 AK2: with the keyboard alone should move a frame and stay at it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keyboard'));
  await writeNotes(page, 'One');
  await drawFrame(page, { x: 200, y: 120, title: 'First' });
  await drawFrame(page, { x: 200, y: 420, title: 'Second' });
  await openList(page);
  const more = page.getByRole('button', { name: 'Move “First” in the list' });
  await more.focus();

  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Move down' }).press('Enter');

  await expect(entries(page)).toHaveText([/Second/, /First/]);
  await expect(more).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(list(page)).toHaveCount(0);
});

test('ZFL-02 AK5: with the link of an object should open the board there and forget the link', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Links'));
  await writeNotes(page, 'One', 'Two');
  const copied = await clipboardOf(page);
  await chooseFromMenu(page, 'Note, Straw: Two', 'Edit', 'Copy link');
  await expect(page.getByText('The link is copied.')).toBeVisible();

  const other = await mira.newPage();
  await other.goto(copied());

  await expect(other.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
  await expect(objectOn(other, 'Note, Straw: Two')).toBeVisible();
  expect(new URL(other.url()).hash).toBe('');
});

test('ZFL-02 AK5: with the link of a frame should open the board there', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Links'));
  await writeNotes(page, 'One');
  await drawFrame(page, { x: 200, y: 120, title: 'Goal' });
  const copied = await clipboardOf(page);
  const bar = page.getByRole('toolbar', { name: 'Selected objects' });
  await bar.getByRole('button', { name: 'More', exact: true }).click();
  await chooseWithin(page, 'Edit', 'Copy link');
  await expect(page.getByText('The link is copied.')).toBeVisible();

  const other = await mira.newPage();
  await other.goto(copied());

  await expect(other.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
  // Nearer than on the whole board, where the frame is 160 wide.
  await expect
    .poll(async () => (await objectOn(other, 'Frame: Goal').boundingBox())?.width)
    .toBeGreaterThan(200);
  expect(new URL(other.url()).hash).toBe('');
});

test.describe(() => {
  // The clock runs so fast that the page gives up a connection it is still waiting for.
  test.use({ expected: [[refusedInFirefox], { scope: 'test' }] });

  test('ZFL-02 AK5: with a clipboard that refuses should leave the link of an object until it is closed', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Links'));
    await writeNotes(page, 'One');
    await page.clock.install();
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'write', {
        value: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
      });
    });
    await chooseFromMenu(page, 'Note, Straw: One', 'Edit', 'Copy link');
    const shown = page.getByText('The browser does not allow copying here.');
    await expect(shown).toBeVisible();

    await page.clock.runFor(60_000);

    await expect(shown).toBeVisible();
  });
});

test('ZFL-02 AK5: with a link to a deleted object should open the board and say so', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Gone');
  await writeNotes(await openBoardPage(mira, board), 'One');

  const page = await mira.newPage();
  await page.goto(`/boards/${board}#object=${crypto.randomUUID()}`);

  await expect(page.getByText('This object no longer exists.')).toBeVisible();
  await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
});

test('ZFL-02 AK3: with a click on the overview map should move the view', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Map'));
  await writeNotes(page, 'One');
  const before = await centerOf(objectOn(page, 'Note, Straw: One'));

  await page.keyboard.press('m');
  const map = page.getByRole('img', { name: /^Overview map/ });
  const box = await map.boundingBox();
  if (box === null) throw new Error('The map is not visible');
  await page.mouse.click(box.x + 20, box.y + 20);

  await expect
    .poll(async () => (await centerOf(objectOn(page, 'Note, Straw: One'))).x)
    .not.toBeCloseTo(before.x, 0);
  await toggleInView(page, 'Overview map');
  await expect(map).toHaveCount(0);
});

test('OBJ-09 AK1: with a note turned into a shape should keep its text, and take it back', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Convert'));
  await writeNotes(page, 'One');

  await chooseFromMenu(page, 'Note, Straw: One', 'Edit', 'Turn into shape');

  await expect(objectOn(page, 'Rectangle: One')).toBeVisible();
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+z`);
  await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
});

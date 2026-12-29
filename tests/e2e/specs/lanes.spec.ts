import { expect, type Locator, type Page } from '@playwright/test';
import { expectAt, objectOn, openBoardPage, settledCenterOf, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const lanes = (page: Page): Locator => objectOn(page, /^Swimlanes/);
const lane = (page: Page, name: string): Locator => page.getByRole('group', { name, exact: true });
const note = (page: Page): Locator => objectOn(page, /^Note, Straw: Paint/);

type SignIn = (
  person: DemoKey,
) => ReturnType<Page['context']> | Promise<ReturnType<Page['context']>>;

/** Three lanes on the board, the first two with a name. */
async function openLanes(signIn: SignIn, baseURL: string | undefined): Promise<Page> {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Lanes'));
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Swimlanes', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^Swimlanes/ })).toBeFocused();
  await page.keyboard.type('Kitchen');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Garden');
  await page.keyboard.press('Escape');
  await expect(bar(page)).toBeVisible();
  return page;
}

/** A note in the middle of the first of the three lanes. */
async function writeInFirstLane(page: Page): Promise<void> {
  await settledCenterOf(lanes(page));
  const box = await lanes(page).boundingBox();
  if (box === null) throw new Error('The lanes are not visible');
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  // A little below the middle, because the note is as high as the lane and must not stick out above.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 6 + 10);
  await page.keyboard.type('Paint');
  await page.keyboard.press('Escape');
  await expect(note(page)).toBeVisible();
}

async function openList(page: Page): Promise<void> {
  await bar(page).getByRole('button', { name: 'Lanes', exact: true }).click();
}

test('OBJ-13 AK1, BAR-03 AK1: with the list of lanes should add, order, resize and delete them without dragging', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);
  await openList(page);
  await expectAccessible(page, true);

  await lane(page, 'Kitchen').getByRole('button', { name: 'Move down' }).click();
  await expect(lane(page, 'Garden').getByRole('button', { name: 'Move up' })).toBeDisabled();
  await lane(page, 'Garden').getByRole('spinbutton', { name: 'Size' }).fill('260');
  await page.keyboard.press('Enter');
  await lane(page, 'Kitchen').getByRole('button', { name: 'Add a lane after this one' }).click();
  await expect(lane(page, 'Lane 4')).toBeVisible();
  await lane(page, 'Lane 4').getByRole('button', { name: 'Delete lane' }).click();

  await expect(lane(page, 'Lane 4')).toHaveCount(0);
  await expect(lane(page, 'Garden').getByRole('spinbutton', { name: 'Size' })).toHaveValue('260');
});

test('OBJ-13 AK1, BAR-01 AK1: with a lane named should name the swimlanes by it, also in the list', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);

  await page.getByRole('banner').getByRole('button', { name: 'List', exact: true }).click();

  const list = page.getByRole('complementary', { name: 'List' });
  await expect(list.locator('[data-entry]').filter({ hasText: 'Swimlanes' })).toContainText(
    /Kitchen\s*Garden/,
  );
  await expect(objectOn(page, 'Swimlanes: Kitchen')).toHaveCount(1);
});

test('OBJ-13 AK1, SVE-01 AK1: with the name of a lane searched for should find it', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);
  await page.getByRole('banner').getByRole('button', { name: 'Search this board' }).click();
  const search = page.getByRole('search', { name: 'Search this board' });

  await search.getByRole('searchbox').fill('garden');

  await expect(search.getByText('1 of 1')).toBeVisible();
});

test('OBJ-13 AK2: with another lane chosen should move the note there and take it back in one step', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);
  await writeInFirstLane(page);
  const before = await settledCenterOf(note(page));
  const across = ((await lanes(page).boundingBox())?.height ?? 0) / 3;

  await bar(page).getByRole('button', { name: 'Move to lane' }).click();
  await page.getByRole('radio', { name: 'Garden' }).click();
  await expectAt(note(page), before.x, before.y + across);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Undo' }).click();

  await expectAt(note(page), before.x, before.y);
});

test('OBJ-13 AK4: with the plus between two lanes should name the new one, push the others and take it back in one step', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);
  const height = async () => Math.round((await lanes(page).boundingBox())?.height ?? 0);
  await settledCenterOf(lanes(page));
  const box = await lanes(page).boundingBox();
  if (box === null) throw new Error('The lanes are not visible');

  await page.mouse.move(box.x + 2, box.y + box.height / 3, { steps: 3 });
  await page.getByRole('button', { name: 'Add a lane after this one', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^Swimlanes/ })).toBeFocused();
  await page.keyboard.type('Cellar');
  await page.keyboard.press('Escape');
  await expect.poll(height).toBeCloseTo((box.height * 4) / 3, -1);
  await openList(page);
  await expect(lane(page, 'Cellar').getByRole('button', { name: 'Move up' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();

  await expect.poll(height).toBeCloseTo(box.height, -1);
});

test('OBJ-13 AK1: with the direction changed should stand upright and keep the note in its lane', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);
  await writeInFirstLane(page);
  await selectLanes(page);
  await openList(page);

  await page
    .getByRole('group', { name: 'Direction' })
    .getByRole('button', { name: 'Vertical' })
    .click();
  await page.keyboard.press('Escape');

  await expect
    .poll(async () => {
      const box = await lanes(page).boundingBox();
      return (box?.height ?? 0) > (box?.width ?? 0);
    })
    .toBe(true);
  const box = await lanes(page).boundingBox();
  const { x } = await settledCenterOf(note(page));
  expect(x).toBeLessThan((box?.x ?? 0) + (box?.width ?? 0) / 3);
});

test('OBJ-13 AK3: with a lane deleted should leave its note where it is', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);
  await writeInFirstLane(page);
  const before = await settledCenterOf(note(page));
  await page.keyboard.press('Escape');
  // The titles at the beginning of the lanes are the place to catch all of them.
  const box = await lanes(page).boundingBox();
  if (box === null) throw new Error('The lanes are not visible');
  await page.mouse.click(box.x + 90, box.y + (box.height * 5) / 6);
  await openList(page);

  await lane(page, 'Kitchen').getByRole('button', { name: 'Delete lane' }).click();

  await expect(lane(page, 'Kitchen')).toHaveCount(0);
  await expectAt(note(page), before.x, before.y);
});

/** Lanes of their first size, in the units of the board. */
const START = { lane: 200, length: 1100 };

/**
 * Drags from one point of the lanes to another, both in units of the board from their upper left
 * corner. Says how large a unit is on the screen.
 */
async function dragLanes(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<number> {
  await settledCenterOf(lanes(page));
  const box = await lanes(page).boundingBox();
  if (box === null) throw new Error('The lanes are not visible');
  const scale = box.width / START.length;
  await page.mouse.move(box.x + from.x * scale, box.y + from.y * scale);
  await page.mouse.down();
  await page.mouse.move(box.x + to.x * scale, box.y + to.y * scale, { steps: 6 });
  await page.mouse.up();
  return scale;
}

/** Selects all lanes by the title of the last one. */
async function selectLanes(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await settledCenterOf(lanes(page));
  const box = await lanes(page).boundingBox();
  if (box === null) throw new Error('The lanes are not visible');
  await page.mouse.click(box.x + 90 * (box.width / START.length), box.y + (box.height * 5) / 6);
  await expect(bar(page).getByRole('button', { name: 'Lanes', exact: true })).toBeVisible();
}

test('OBJ-13 AK1, AK2: with the end of a lane dragged should make it larger, move what lies behind it, and take both back in one step', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);
  await writeInFirstLane(page);
  await selectLanes(page);
  await dragLanes(page, { x: 12, y: 100 }, { x: 12, y: 230 });
  const before = await settledCenterOf(note(page));

  const scale = await dragLanes(page, { x: 110, y: START.lane }, { x: 110, y: START.lane + 60 });
  await expectAt(note(page), before.x, before.y + 60 * scale);
  await page.getByRole('button', { name: 'Undo' }).click();

  await expectAt(note(page), before.x, before.y);
});

test('OBJ-13 AK1, AK2: with a lane dragged behind the next one should take its note along', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);
  await writeInFirstLane(page);
  await selectLanes(page);
  const before = await settledCenterOf(note(page));

  const scale = await dragLanes(page, { x: 12, y: 100 }, { x: 12, y: 230 });

  await expectAt(note(page), before.x, before.y + START.lane * scale);
  await openList(page);
  await expect(lane(page, 'Garden').getByRole('button', { name: 'Move up' })).toBeDisabled();
});

test('OBJ-13 AK1: with the end of all lanes dragged should make them shorter', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);
  const middle = (3 * START.lane) / 2;

  const scale = await dragLanes(
    page,
    { x: START.length, y: middle },
    { x: START.length - 200, y: middle },
  );

  await expect
    .poll(async () => Math.round(((await lanes(page).boundingBox())?.width ?? 0) / scale))
    .toBeCloseTo(START.length - 200, -1);
});

test('OBJ-13 AK2: with a note dragged into another lane should belong to that one', async ({
  signIn,
  baseURL,
}) => {
  const page = await openLanes(signIn, baseURL);
  await writeInFirstLane(page);
  const { x, y } = await settledCenterOf(note(page));
  const box = await lanes(page).boundingBox();
  const across = (box?.height ?? 0) / 3;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + across, { steps: 6 });
  await page.mouse.up();

  await expectAt(note(page), x, y + across);
  await bar(page).getByRole('button', { name: 'Move to lane' }).click();
  await expect(page.getByRole('radio', { name: 'Garden' })).toBeChecked();
});

import { expect, type Locator, type Page } from '@playwright/test';
import { objectOn, openBoardPage, settledCenterOf, writeNotes } from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });

async function insert(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

type SignIn = (
  person: DemoKey,
) => ReturnType<Page['context']> | Promise<ReturnType<Page['context']>>;

async function open(signIn: SignIn, baseURL: string | undefined, name: string): Promise<Page> {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, name));
  await writeNotes(page, 'One');
  return page;
}

test('OBJ-12 AK1: with a sticker searched for should put it on the board', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Stickers');
  await insert(page, 'Sticker');
  await expect(page.getByRole('searchbox', { name: 'Search' })).toBeFocused();
  await page.keyboard.type('rock');
  await expectAccessible(page);

  await page.keyboard.press('Enter');

  // The panel stays open and has the same name without a colon.
  await expect(objectOn(page, /^Sticker:/)).toBeVisible();
});

test('OBJ-12 AK2, ZFL-11 AK2: with an address in the search should become a link card nobody loads', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Links');
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.getByRole('button', { name: 'Insert more' }).click();

  await page.keyboard.type('https://example.com/plan');
  await page.getByRole('button', { name: 'Link card to example.com' }).click();

  await expect(objectOn(page, /^Link card/)).toBeVisible();
  const link = bar(page).getByRole('link', { name: 'Open link' });
  await expect(link).toHaveAttribute('href', 'https://example.com/plan');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(requests.filter((url) => url.includes('example.com'))).toEqual([]);
});

test('OBJ-12 AK2: with a link card chosen should ask for the address and explain a wrong one', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Address');
  await insert(page, 'Link card');
  const address = page.getByRole('textbox', { name: 'Address' });
  await expect(address).toBeFocused();
  await page.keyboard.type('garden');
  await page.keyboard.press('Enter');
  await expect(page.getByText('This is not a web or email address.')).toBeVisible();
  await expect(address).toBeFocused();
  await expectAccessible(page);

  await address.fill('example.com/plan');
  await page.getByRole('button', { name: 'Insert', exact: true }).click();

  await expect(objectOn(page, /^Link card:/)).toBeVisible();
  await expect(bar(page).getByRole('link', { name: 'Open link' })).toHaveAttribute(
    'href',
    'https://example.com/plan',
  );
});

for (const width of [1440, 390, 320]) {
  test(`OBJ-12 AK1: with ${String(width)} pixels should give every sticker room`, async ({
    signIn,
    baseURL,
  }) => {
    const page = await open(signIn, baseURL, 'Room for stickers');
    await page.setViewportSize({ width, height: 800 });
    await insert(page, 'Sticker');
    const stickers = page.getByRole('group', { name: 'Stickers' }).getByRole('button');
    await expect(stickers.first()).toBeVisible();

    const [first, second, below] = await Promise.all(
      [0, 1, 6].map((index) => stickers.nth(index).boundingBox()),
    );

    expect(first?.width).toBeGreaterThanOrEqual(40);
    expect(first?.height).toBeGreaterThanOrEqual(40);
    expect(second?.x).toBeGreaterThan((first?.x ?? 0) + (first?.width ?? 0));
    expect(below?.x).toBeCloseTo(first?.x ?? 0, 0);
    expect(await overflow(page)).toBe(0);
  });
}

test('OBJ-08 AK2: with Tab should go through the cells and add a row behind the last one', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Table');
  await insert(page, 'Table');
  await expect(page.getByRole('textbox', { name: /^Table/ })).toBeFocused();

  for (let cell = 1; cell <= 10; cell += 1) {
    await page.keyboard.type(`Cell ${String(cell)}`);
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Escape');

  await bar(page).getByRole('button', { name: 'Rows' }).click();
  await expect(page.getByRole('group', { name: '4. Cell 10' })).toBeVisible();
});

test('OBJ-08 AK4: with a click below the table should start writing in the first cell of the last row', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Add a row');
  await insert(page, 'Table');
  const field = page.getByRole('textbox', { name: /^Table/ });
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Add row', exact: true }).click();

  await expect(field).toBeFocused();
  await page.keyboard.type('Last');
  await page.keyboard.press('Escape');
  await bar(page).getByRole('button', { name: 'Rows' }).click();
  await expect(page.getByRole('group', { name: '4. Last' })).toBeVisible();
});

test('OBJ-08 AK1: with the list of rows should order and delete them without dragging', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Rows');
  await insert(page, 'Table');
  await expect(page.getByRole('textbox', { name: /^Table/ })).toBeFocused();
  await page.keyboard.type('First');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('Second');
  await page.keyboard.press('Escape');
  await bar(page).getByRole('button', { name: 'Rows' }).click();
  await expectAccessible(page, true);

  await page
    .getByRole('group', { name: '1. First' })
    .getByRole('button', { name: 'Move down' })
    .click();
  await expect(page.getByRole('group', { name: '2. First' })).toBeVisible();
  await page
    .getByRole('group', { name: '1. Second' })
    .getByRole('button', { name: 'Delete row' })
    .click();

  await expect(page.getByRole('group', { name: '1. First' })).toBeVisible();
});

test('OBJ-09 AK1: with a card written should mark it as done from the bar', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Card');
  await insert(page, 'Card');
  await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
  await page.keyboard.type('Buy seeds');
  await page.keyboard.press('Escape');
  await expect(objectOn(page, /^Card: Buy seeds/)).toBeVisible();
  const done = bar(page).getByRole('button', { name: 'Done' });

  await done.click();

  await expect(done).toHaveAttribute('aria-pressed', 'true');
  await expectAccessible(page);
});

test('OBJ-10 AK1: with a kanban board should add a column behind another one', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Kanban');
  await insert(page, 'Kanban board');
  await expect(page.getByRole('textbox', { name: /^Kanban board/ })).toBeFocused();
  await page.keyboard.press('Escape');

  await bar(page).getByRole('button', { name: 'Columns' }).click();
  await page
    .getByRole('group', { name: 'To do' })
    .getByRole('button', { name: 'Insert a column on the right' })
    .click();

  await expect(page.getByRole('group', { name: 'Column 2' })).toBeVisible();
});

test('OBJ-10 AK3: with the plus beside a kanban board and between two columns should name the new ones at once', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'More columns');
  await insert(page, 'Kanban board');
  const field = page.getByRole('textbox', { name: /^Kanban board/ });
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await expect(field).toBeFocused();
  await page.keyboard.type('Later');
  await page.keyboard.press('Escape');
  const kanban = objectOn(page, /^Kanban board/);
  await settledCenterOf(kanban);
  const box = await kanban.boundingBox();
  // Four columns of 264 with gaps of 12 in between and around them.
  const scale = (box?.width ?? 0) / 1116;
  await page.mouse.move((box?.x ?? 0) + 282 * scale, (box?.y ?? 0) + 2, { steps: 3 });
  await page.getByRole('button', { name: 'Insert a column on the right', exact: true }).click();
  await expect(field).toBeFocused();
  await page.keyboard.type('Next');
  await page.keyboard.press('Escape');

  await bar(page).getByRole('button', { name: 'Columns' }).click();
  await expect(page.getByRole('listitem').getByRole('group')).toHaveCount(5);
  await expect(
    page.getByRole('listitem').nth(1).getByRole('group', { name: 'Next' }),
  ).toBeVisible();
  await expect(
    page.getByRole('listitem').nth(4).getByRole('group', { name: 'Later' }),
  ).toBeVisible();
  await expectAccessible(page, true);
});

test('OBJ-10 AK4: with the plus in a column and the one of a card should put cards below each other', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Cards');
  await insert(page, 'Kanban board');
  await expect(page.getByRole('textbox', { name: /^Kanban board/ })).toBeFocused();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Add a card to “In progress”', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
  await page.keyboard.type('Dig');
  await page.keyboard.press('Escape');
  await bar(page).getByRole('button', { name: 'Add a card below' }).click();
  await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
  await page.keyboard.type('Water');
  await page.keyboard.press('Escape');

  const [dig, water, kanban] = await Promise.all(
    [/^Card: Dig/, /^Card: Water/, /^Kanban board/].map(async (name) => {
      const object = objectOn(page, name);
      await settledCenterOf(object);
      return object.boundingBox();
    }),
  );
  expect(water?.x).toBeCloseTo(dig?.x ?? 0, 0);
  expect(water?.y).toBeGreaterThan((dig?.y ?? 0) + (dig?.height ?? 0));
  // The middle one of three columns.
  expect((dig?.x ?? 0) + (dig?.width ?? 0) / 2).toBeCloseTo(
    (kanban?.x ?? 0) + (kanban?.width ?? 0) / 2,
    -1,
  );
});

test('OBJ-10 AK1: with typing right after inserting a kanban board should lose no letter', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'At once');
  await insert(page, 'Kanban board');

  await page.keyboard.type('Party');
  await page.keyboard.press('Escape');

  await expect(objectOn(page, 'Kanban board: Party')).toBeVisible();
});

test('OBJ-11, ZFL-11 AK3: with a mind map beside a note should not grow over it', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Room to grow');
  await insert(page, 'Mind map');
  await expect(page.getByRole('textbox', { name: /^Mind map topic/ })).toBeFocused();

  await page.keyboard.type('Garden and yard');
  await page.keyboard.press('Escape');

  const topic = objectOn(page, /^Mind map topic: Garden/);
  await settledCenterOf(topic);
  const [own, note] = await Promise.all([
    topic.boundingBox(),
    objectOn(page, /^Note, Straw: One/).boundingBox(),
  ]);
  if (own === null || note === null) throw new Error('Something is not visible');
  const isApart =
    own.x + own.width <= note.x ||
    note.x + note.width <= own.x ||
    own.y + own.height <= note.y ||
    note.y + note.height <= own.y;
  expect(isApart).toBe(true);
});

test('OBJ-11 AK3: with the plus on the left and the one of the new topic should grow there', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Topics'));
  await insert(page, 'Mind map');
  const field = page.getByRole('textbox', { name: /^Mind map topic/ });
  await expect(field).toBeFocused();
  await page.keyboard.type('Garden');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Add a subtopic on the right' })).toBeVisible();
  await expectAccessible(page, true);

  await page.getByRole('button', { name: 'Add a subtopic on the left' }).click();
  await expect(field).toBeFocused();
  await page.keyboard.type('Beds');
  await page.keyboard.press('Escape');
  // The bar has one of the same name, and the plus stands behind it.
  const more = page.getByRole('button', { name: 'Add a subtopic', exact: true });
  await expect(more).toHaveCount(2);
  await more.last().click();
  await expect(field).toBeFocused();
  await page.keyboard.type('Paths');
  await page.keyboard.press('Escape');

  const [garden, beds, paths] = await Promise.all(
    ['Garden', 'Beds', 'Paths'].map(async (name) => {
      const topic = objectOn(page, new RegExp(`^Mind map topic: ${name}`));
      await settledCenterOf(topic);
      return topic.boundingBox();
    }),
  );
  expect(beds?.x).toBeLessThan(garden?.x ?? 0);
  expect(paths?.x).toBeLessThan(beds?.x ?? 0);
});

test('OBJ-11 AK1: with Tab and Enter should let a mind map grow while writing', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Mind map');
  await insert(page, 'Mind map');

  await page.keyboard.type('Garden');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Beds');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Paths');
  await page.keyboard.press('Escape');

  const [garden, beds, paths] = await Promise.all(
    ['Garden', 'Beds', 'Paths'].map(async (name) => {
      const topic = objectOn(page, new RegExp(name));
      await expect(topic).toBeVisible();
      return topic.boundingBox();
    }),
  );
  expect(beds?.x).toBeGreaterThan((garden?.x ?? 0) + (garden?.width ?? 0));
  expect(paths?.x).toBeCloseTo(beds?.x ?? 0, 0);
  expect(paths?.y).toBeGreaterThan(beds?.y ?? 0);
});

test('OBJ-11 AK4: with arrows on a topic should go to the next one and say it', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Mind map');
  await insert(page, 'Mind map');
  await expect(page.getByRole('textbox', { name: /^Mind map topic/ })).toBeFocused();
  await page.keyboard.type('Garden');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Beds');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Paths');
  await page.keyboard.press('Escape');

  await page.keyboard.press('ArrowUp');

  const beds = objectOn(page, /Beds/);
  await expect(objectOn(page, /Paths/)).not.toHaveAttribute('aria-current');
  await expect(beds).toHaveAttribute('aria-current', 'true');
  // The list of objects has been put in order by now.
  await expect(beds).toBeFocused();
});

test('OBJ-11 AK4: with the first topic selected should lead to its topics by Tab and Space', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  // Tab follows the reading order, so nothing else may stand beside the map.
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Topics'));
  await insert(page, 'Mind map');
  await expect(page.getByRole('textbox', { name: /^Mind map topic/ })).toBeFocused();
  await page.keyboard.type('Garden');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Beds');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Paths');
  await page.keyboard.press('Escape');
  const [garden, beds, paths] = [/Garden/, /Beds/, /Paths/].map((name) => objectOn(page, name));
  if (!garden || !beds || !paths) throw new Error('There are three topics.');
  await page.keyboard.press('ArrowLeft');
  await expect(garden).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(paths).toBeFocused();
  await page.keyboard.press('Space');
  await expect(garden).not.toHaveAttribute('aria-current');
  await expect(paths).toHaveAttribute('aria-current', 'true');

  await page.keyboard.press('ArrowUp');
  await expect(beds).toBeFocused();
});

test('OBJ-06 AK1, AK4: with the pen should draw, and with the eraser take it away again', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Pen');
  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  const stroke = objectOn(page, /^Stroke/);

  await page.mouse.move(200, 200);
  await page.mouse.down();
  await page.mouse.move(400, 220, { steps: 8 });
  await page.mouse.up();
  await expect(stroke).toHaveCount(1);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Eraser' }).click();
  await page.mouse.move(300, 150);
  await page.mouse.down();
  await page.mouse.move(300, 280, { steps: 8 });
  await page.mouse.up();

  await expect(stroke).toHaveCount(0);
});

test('OBJ-06 AK4: with only parts wanted should leave both ends of a line', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Parts');
  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  await page.mouse.move(200, 200);
  await page.mouse.down();
  await page.mouse.move(400, 200, { steps: 8 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Eraser' }).click();
  await page.getByRole('button', { name: 'Only parts' }).click();

  await page.mouse.move(300, 150);
  await page.mouse.down();
  await page.mouse.move(300, 280, { steps: 8 });
  await page.mouse.up();

  await expect(objectOn(page, /^Stroke/)).toHaveCount(2);
});

test('OBJ-06 AK1: with the marker chosen by key should draw and offer its own colours', async ({
  signIn,
  baseURL,
}) => {
  const page = await open(signIn, baseURL, 'Marker');
  await page.keyboard.press('Shift+P');
  const options = page.getByRole('toolbar', { name: /Marker/ });
  await expect(options.getByRole('button', { name: 'Marker' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(options.getByRole('button', { name: 'Yellow' })).toBeVisible();

  await page.mouse.move(200, 200);
  await page.mouse.down();
  await page.mouse.move(400, 220, { steps: 8 });
  await page.mouse.up();

  await expect(objectOn(page, /^Stroke/)).toHaveCount(1);
});

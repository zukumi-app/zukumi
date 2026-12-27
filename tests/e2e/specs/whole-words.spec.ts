import { expect, type Page } from '@playwright/test';
import {
  leaveFirstNote,
  objectOn,
  openBoardPage,
  openWithUsualTools,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const words = 'Bring two ladders';

async function drag(page: Page): Promise<void> {
  await page.mouse.move(420, 200);
  await page.mouse.down();
  await page.mouse.move(520, 230, { steps: 4 });
  await page.mouse.move(720, 330, { steps: 4 });
  await page.mouse.up();
}

const withKey =
  (key: string, place = (page: Page) => page.mouse.click(500, 250)) =>
  async (page: Page) => {
    await page.keyboard.press(key);
    await place(page);
  };

const fromMenu = (name: string) => async (page: Page) => {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name, exact: true }).click();
};

/** Everything written on the board, as the server has saved it. */
async function savedWords(page: Page, board: string): Promise<string[]> {
  const response = await page.request.get(`/api/boards/${board}/document`);
  const { objects } = (await response.json()) as {
    objects: {
      texts: Record<string, { content: { content: { content?: { text: string }[] }[] } }>;
    }[];
  };
  return objects.flatMap(({ texts }) =>
    Object.values(texts).flatMap(({ content }) =>
      content.content.map((line) => (line.content ?? []).map(({ text }) => text).join('')),
    ),
  );
}

/** Every way to a field for writing, and what the object is called then. */
const ways: readonly (readonly [string, (page: Page) => Promise<void>, string])[] = [
  ['a note', withKey('n'), 'Note, Straw'],
  ['a text at a point', withKey('t'), 'Text'],
  ['a text of a drawn width', withKey('t', drag), 'Text'],
  [
    'a text from the toolbar',
    async (page) => {
      await page
        .getByRole('toolbar', { name: 'Tools' })
        .getByRole('button', { name: 'Text', exact: true })
        .click();
      await page.mouse.click(500, 250);
    },
    'Text',
  ],
  ['a shape', withKey('r'), 'Rectangle'],
  ['a frame', withKey('f', drag), 'Frame'],
  ['a table', fromMenu('Table'), 'Table'],
  ['a card', fromMenu('Card'), 'Card'],
  ['a Kanban board', fromMenu('Kanban board'), 'Kanban board'],
  ['a mind map', fromMenu('Mind map'), 'Mind map topic'],
  [
    'a connector',
    async (page) => {
      await withKey('l', drag)(page);
      // Its free end offers what to put there.
      await page.keyboard.press('Escape');
      await expect(objectOn(page, /^Connector/)).toBeVisible();
      // The line begins downwards, its middle lies beside the middle of the object.
      await page.mouse.dblclick(420, 260);
    },
    'Connector',
  ],
];

if (needsServer) {
  // On an empty board, where the object being written in is also the first one there is.
  for (const [name, start, kind] of ways) {
    test(`OBJ-01, ZUS-01 AK1: with ${name} written on an empty board should keep every word for everybody`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const aylin = await signIn('aylin');
      const board = await createBoard(mira, baseURL, 'Whole words', aylin);
      const page = await openWithUsualTools(mira, board);
      const other = await openBoardPage(aylin, board);
      await leaveFirstNote(page);
      const written = new RegExp(`^${kind}: ${words}`);

      await start(page);
      await expect(page.getByRole('textbox', { name: new RegExp(`^${kind}`) })).toBeFocused();
      await page.keyboard.type(words, { delay: 20 });
      // Whoever still writes has a field, everything after it would be shortcuts.
      await expect(page.getByRole('textbox', { name: new RegExp(`^${kind}`) })).toBeFocused();
      await page.keyboard.press('Escape');

      await expect(objectOn(page, written)).toBeVisible();
      await expect(objectOn(other, written)).toBeVisible();
      await page.reload();
      await expect(objectOn(page, written)).toBeVisible();
    });
  }

  test('ZUS-05: with the page reloaded right behind the last key should still have every word', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Whole words'));
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.type(words);
    await page.reload();

    await expect(objectOn(page, new RegExp(`^Note, Straw: ${words}`))).toBeVisible();
  });

  test('ZUS-01 AK1: with a lane named on an empty board should keep every word for everybody', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Whole words', aylin);
    const page = await openBoardPage(mira, board);
    const other = await openBoardPage(aylin, board);
    await leaveFirstNote(page);

    await fromMenu('Swimlanes')(page);
    await expect(page.getByRole('textbox', { name: /^Swimlanes/ })).toBeFocused();
    await page.keyboard.type(words, { delay: 20 });
    await page.keyboard.press('Escape');

    // The name of the object leaves out its lanes, so the document has to answer.
    await expect.poll(() => savedWords(page, board)).toContain(words);
    await expect(objectOn(other, /^Swimlanes/)).toBeVisible();
  });
}

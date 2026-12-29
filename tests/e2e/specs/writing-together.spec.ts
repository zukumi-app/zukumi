import { expect, type BrowserContext, type Page } from '@playwright/test';
import {
  centerOf,
  clickObject,
  objectOn,
  openBoardPage,
  pasteInto,
  statusLine,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import {
  expectAllOf,
  expectShown,
  shownText,
  savedText,
  typeOn,
  typingFor,
} from '../typing-together.ts';

/** Everyone has the same note open, with the caret behind "Hallo". */
async function openTogether(
  board: string,
  first: BrowserContext,
  others: readonly BrowserContext[],
): Promise<[Page, ...Page[]]> {
  const page = await openBoardPage(first, board);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type('Hallo');
  await expect(statusLine(page, 'Saved')).toBeVisible();
  const pages = await Promise.all(others.map((context) => openBoardPage(context, board)));
  for (const other of pages) {
    const { x, y } = await centerOf(objectOn(other, /: Hallo\b/));
    await other.mouse.dblclick(x, y);
    await expect(writingField(other)).toBeFocused();
    await other.keyboard.press('ControlOrMeta+ArrowRight');
  }
  return [page, ...pages];
}

if (needsServer) {
  for (const people of [2, 3] as const) {
    for (const start of [101, 202, 303, 404, 505, 606, 707, 808]) {
      test(`OBJ-01 AK4: with ${String(people)} people typing in one note should keep every key, start ${String(start)}`, async ({
        signIn,
        baseURL,
      }) => {
        const owner = await signIn('mira');
        const others = [await signIn('aylin'), await signIn('emil')].slice(0, people - 1);
        const board = await createBoard(owner, baseURL, 'Together', ...others);
        const pages = await openTogether(board, owner, others);
        const [reader] = pages;
        const typings = typingFor(people, start);

        await Promise.all(
          pages.map((page, index) => typeOn(page, typings[index] ?? { keys: [], pauses: [] })),
        );

        // A busy server answers late. Only once everybody reads that all is saved, nothing may be
        // missing, and until then the test may take the time it has.
        await expect(async () => {
          for (const page of pages) await expect(statusLine(page, 'Saved')).toBeVisible();
          const saved = await savedText(reader, board);
          const shown = await Promise.all(pages.map(shownText));
          expect(shown).toEqual(pages.map(() => saved));
          expect(saved.slice(0, 5)).toBe('Hallo');
          expectAllOf(saved.slice(5), typings);
        }).toPass();
      });
    }
  }

  test('OBJ-01 AK4: with two people typing at the same place should keep the words of each together', async ({
    signIn,
    baseURL,
  }) => {
    const owner = await signIn('mira');
    const other = await signIn('aylin');
    const board = await createBoard(owner, baseURL, 'Words', other);
    const [mira, aylin] = await openTogether(board, owner, [other]);
    if (aylin === undefined) throw new Error('Two people have the board open');

    await Promise.all([
      mira.keyboard.type(' von Mira', { delay: 90 }),
      aylin.keyboard.type(' und Aylin', { delay: 80 }),
    ]);

    await expect
      .poll(() => savedText(mira, board))
      .toMatch(/^Hallo( von Mira und Aylin| und Aylin von Mira)$/);
    const saved = await savedText(mira, board);
    await expectShown(mira, saved);
    await expectShown(aylin, saved);
  });

  test('ZFL-13 AK2: with undo of an own note someone else has worked on should keep it and say so', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Kept', aylin);
    const page = await openBoardPage(mira, board);
    await page.keyboard.press('Escape');
    await page.keyboard.press('n');
    await page.mouse.click(300, 300);
    await page.keyboard.type('Mine');
    await page.keyboard.press('Escape');
    const other = await openBoardPage(aylin, board);
    await clickObject(other, 'Note, Straw: Mine');
    await other
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Mint', exact: true })
      .click();
    await expect(objectOn(page, 'Note, Mint: Mine')).toBeVisible();

    // First the text, then the note itself.
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');

    await expect(
      page.getByText('Someone else has worked on your object, so it stays.'),
    ).toBeVisible();
    await expect(objectOn(page, /^Note, Mint/)).toHaveCount(1);
  });

  test('ZFL-13 AK2: with undo while two people write should take back only the own text', async ({
    signIn,
    baseURL,
  }) => {
    const owner = await signIn('mira');
    const other = await signIn('aylin');
    const board = await createBoard(owner, baseURL, 'Undo together', other);
    const [mira, aylin] = await openTogether(board, owner, [other]);
    await mira.keyboard.press('ControlOrMeta+ArrowLeft');
    await mira.keyboard.type('Mira: ');
    await aylin?.keyboard.type(' und Aylin');
    await expect.poll(() => savedText(mira, board)).toBe('Mira: Hallo und Aylin');
    await expectShown(mira, 'Mira: Hallo und Aylin');

    await mira.keyboard.press('ControlOrMeta+z');

    await expect.poll(() => savedText(mira, board)).toMatch(/^(Hallo)? und Aylin$/);
  });

  test('OBJ-01 AK4: with several lines pasted while someone else types should keep both', async ({
    signIn,
    baseURL,
  }) => {
    const owner = await signIn('mira');
    const other = await signIn('aylin');
    const board = await createBoard(owner, baseURL, 'Paste together', other);
    const [mira, aylin] = await openTogether(board, owner, [other]);

    await Promise.all([
      aylin?.keyboard.type(' und Aylin', { delay: 60 }),
      pasteInto(mira, '\none\n\ntwo'),
    ]);

    await expect
      .poll(() => savedText(mira, board))
      .toMatch(/^Hallo(\none\n\ntwo und Aylin| und Aylin\none\n\ntwo)$/);
    await expectShown(mira, await savedText(mira, board));
  });

  test('ZUS-05 AK2: with a text refused because both together are too long should go on from what is saved', async ({
    signIn,
    baseURL,
  }) => {
    const owner = await signIn('mira');
    const other = await signIn('aylin');
    const board = await createBoard(owner, baseURL, 'Too long', other);
    const [mira, aylin = mira] = await openTogether(board, owner, [other]);
    await pasteInto(mira, 'a'.repeat(7_000));
    await expect.poll(async () => (await savedText(mira, board)).length).toBe(7_005);

    // Each field accepts 10,000 characters, the server 12,000 for both.
    const before = await savedText(mira, board);
    const additions = ['c'.repeat(2_900), 'b'.repeat(2_900)] as const;
    await Promise.all([pasteInto(mira, additions[0]), pasteInto(aylin, additions[1])]);

    const refused = (page: Page) =>
      page
        .getByRole('button', { name: 'Something was not saved' })
        .filter({ visible: true })
        .count();
    await expect.poll(async () => (await refused(mira)) + (await refused(aylin))).toBe(1);
    await expect
      .poll(async () => {
        const saved = await savedText(mira, board);
        return [await shownText(mira), await shownText(aylin)].every((text) => text === saved);
      })
      .toBe(true);
    const isMiraRefused = (await refused(mira)) === 1;
    const [taken, kept] = isMiraRefused ? additions.toReversed() : additions;
    const saved = await savedText(mira, board);
    expect(saved).toContain(taken);
    expect(saved.replace(taken, '')).toBe(before);

    const page = isMiraRefused ? mira : aylin;
    await page.keyboard.type('!');

    await expect.poll(async () => (await savedText(mira, board)).length).toBe(saved.length + 1);
    const continued = await savedText(mira, board);
    expect(continued.replace('!', '')).toBe(saved);
    for (const each of [mira, aylin]) await expectShown(each, continued);
    await page
      .getByRole('button', { name: 'Something was not saved' })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole('dialog')).toContainText(kept);
  });
}

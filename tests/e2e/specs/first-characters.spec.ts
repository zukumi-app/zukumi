import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  objectOn,
  openBoardPage,
  statusLine,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { fullField, holdFieldBack, plainField } from '../first-field.ts';
import { createBoard, test } from '../real-server.ts';
import { savedText } from '../typing-together.ts';

/** What is on the board arrives only once the test lets it. */
async function holdBoardBack(page: Page): Promise<() => void> {
  const { promise: isWanted, resolve } = Promise.withResolvers<undefined>();
  await page.route('**/document', async (route) => {
    await isWanted;
    await route.continue();
  });
  return () => {
    resolve(undefined);
  };
}

const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name, exact: true });

test.describe('first characters', () => {
  test('BRD-03 AK1, Q-08: with somebody typing before the board is there should write all of it in the note', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Quick start');
    const page = await mira.newPage();
    const release = await holdBoardBack(page);
    await page.goto(`/boards/${board}`);
    await expect(tool(page, 'Select')).toBeVisible();
    await page.keyboard.type('Bring tee');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('n ladders');

    release();
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type(' and rope');

    await expect(fullField(page)).toHaveText('Bring ten ladders and rope');
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => savedText(page, board)).toBe('Bring ten ladders and rope');
    await expect(objectOn(page, /./)).toHaveCount(1);
  });

  test('BRD-03 AK1, Q-08: with somebody typing before the canvas is there should lose nothing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Even quicker');
    const page = await mira.newPage();
    const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
    await page.route(`**/api/boards/${board}`, async (route) => {
      await isWanted;
      await route.continue();
    });
    await page.goto(`/boards/${board}`);
    await expect(page.getByRole('main').getByRole('status')).toBeAttached();
    await expect(page.locator('[data-area=canvas]')).toHaveCount(0);
    await page.keyboard.type('Ladder');

    letItCome(undefined);

    await expect(fullField(page)).toHaveText('Ladder');
    await expect(fullField(page)).toBeFocused();
  });

  test('BRD-03 AK1, Q-08: with a menu opened after the first words should keep the text and the menu', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Gone on');
    const page = await mira.newPage();
    const release = await holdBoardBack(page);
    await page.goto(`/boards/${board}`);
    await expect(tool(page, 'Select')).toBeVisible();
    await page.keyboard.type('Bring ladders');
    await page.getByRole('button', { name: 'Mira Sandhoff, settings' }).click();
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
    await expect(signOut).toBeVisible();

    release();

    await expect(objectOn(page, 'Note, Straw: Bring ladders')).toHaveCount(1);
    await expect.poll(() => savedText(page, board)).toBe('Bring ladders');
    await expect(signOut).toBeVisible();
  });

  test('ZFL-12 AK1: with a shortcut pressed before a board with notes is there should choose the tool then', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Used board');
    const before = await openBoardPage(mira, board);
    await writeNotes(before, 'Soup');
    await expect(statusLine(before, 'Saved')).toBeVisible();
    const page = await mira.newPage();
    const release = await holdBoardBack(page);
    await page.goto(`/boards/${board}`);
    await expect(tool(page, 'Select')).toBeVisible();
    await page.keyboard.press('n');

    release();

    await expect(tool(page, 'Note')).toHaveAttribute('aria-pressed', 'true');
    await expect(objectOn(page, 'Note, Straw: Soup')).toHaveCount(1);
    await expect(writingField(page)).toHaveCount(0);
  });

  test('BRD-03 AK1: with the page left before the board is there should not write on the next one', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const first = await createBoard(mira, baseURL, 'Left again');
    const next = await createBoard(mira, baseURL, 'Next board');
    const page = await mira.newPage();
    const release = await holdBoardBack(page);
    await page.goto(`/boards/${first}`);
    await expect(tool(page, 'Select')).toBeVisible();
    await page.keyboard.type('Bring ladders');
    await page.getByRole('link', { name: 'To the overview' }).click();
    await expect(page).not.toHaveURL(/boards/);

    release();
    await page.locator(`a[href$="${next}"]`).first().click();

    await expect(page).toHaveURL(new RegExp(next));
    await expect(writingField(page)).toBeFocused();
    await expect(fullField(page)).toHaveText('');
  });

  test('BRD-03 AK1, Q-08: with somebody typing while the field loads should keep every character', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'First words');
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, board);
    await expect(plainField(page)).toBeFocused();
    await expect(writingField(page)).toHaveCount(1);
    const typing = page.keyboard.type('The quick brown fox jumps over the lazy dog', { delay: 40 });
    await expect(plainField(page)).toHaveValue(/quick/);

    release();
    await typing;

    await expect(fullField(page)).toBeFocused();
    await expect(writingField(page)).toHaveCount(1);
    await expect(fullField(page)).toHaveText('The quick brown fox jumps over the lazy dog');
    await expect
      .poll(() => savedText(page, board))
      .toBe('The quick brown fox jumps over the lazy dog');
  });

  test('OBJ-01 AK1: with the field taking over should leave place and caret where they are', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Same place');
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, board);
    await expect(plainField(page)).toBeFocused();
    await page.keyboard.type('ab');
    await page.keyboard.press('ArrowLeft');
    const before = await plainField(page).boundingBox();

    release();
    await expect(fullField(page)).toBeFocused();
    const after = await fullField(page).boundingBox();
    await page.keyboard.type('X');

    for (const edge of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs((after?.[edge] ?? 0) - (before?.[edge] ?? 0))).toBeLessThan(1);
    }
    await expect(fullField(page)).toHaveText('aXb');
  });

  test('ZUS-05, Q-08: with the page reloaded before the field is there should put the text on the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Left early');
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, board);
    await expect(plainField(page)).toBeFocused();
    await page.keyboard.type('Bring two ladders');

    await page.reload();
    release();

    await expect(objectOn(page, 'Note, Straw: Bring two ladders')).toHaveCount(1);
    await expect.poll(() => savedText(page, board)).toBe('Bring two ladders');
  });

  test('NOT-01, Q-08: with Tab before the field is there should write in the next note', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Two at once'));
    await expect(plainField(page)).toBeFocused();
    await page.keyboard.type('One');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Two');

    release();

    await expect(fullField(page)).toHaveText('Two');
    await page.keyboard.press('Escape');
    await expect(objectOn(page, 'Note, Straw: One')).toHaveCount(1);
    await expect(objectOn(page, 'Note, Straw: Two')).toHaveCount(1);
  });

  test('ZFL-13, Q-08: with undo after the field has taken over should take the text back', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Undo'));
    await expect(plainField(page)).toBeFocused();
    await page.keyboard.type('One');
    release();
    await expect(fullField(page)).toHaveText('One');

    await page.keyboard.press('ControlOrMeta+z');

    await expect(fullField(page)).toHaveText('');
  });

  test('BRD-03 AK1: with a text finished before the field is there should go on with its note', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Finished early'));
    await expect(plainField(page)).toBeFocused();
    await page.keyboard.type('One');
    await page.keyboard.press('Escape');

    release();

    await expect(objectOn(page, 'Note, Straw: One')).toBeFocused();
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
  });

  test('BRD-03 AK1: with a text finished and deleted before the field is there should leave nothing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Changed my mind'));
    await expect(plainField(page)).toBeFocused();
    await page.keyboard.type('One');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Delete');

    release();

    await expect(plainField(page)).toHaveCount(0);
    await expect(page.getByText('1 object deleted.')).toBeAttached();
    await expect(objectOn(page, /./)).toHaveCount(0);
  });

  test('SVE-01 AK2: with the search opened before the field is there should keep the focus there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Search early'));
    await expect(plainField(page)).toBeFocused();
    await page.keyboard.type('Glue');
    await page.keyboard.press('ControlOrMeta+f');
    const search = page.getByRole('searchbox', { name: 'Search this board' });
    await expect(search).toBeFocused();
    await page.keyboard.type('gl');

    release();

    await expect(objectOn(page, 'Note, Straw: Glue')).toHaveCount(1);
    await page.keyboard.type('ue');
    await expect(search).toHaveValue('glue');
  });

  test('OBJ-01 AK4: with everything marked before the field is there should replace the whole text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'All of it');
    const before = await openBoardPage(mira, board);
    await writeNotes(before, 'Soup');
    await expect(statusLine(before, 'Saved')).toBeVisible();
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, board);
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: Soup'));
    await page.mouse.dblclick(x, y);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('Stew');

    release();

    await expect(fullField(page)).toHaveText('Stew');
  });

  test('OBJ-01 AK4: with a text that is there already should write where the caret was put', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Going on');
    const before = await openBoardPage(mira, board);
    await writeNotes(before, 'Soup');
    await expect(statusLine(before, 'Saved')).toBeVisible();
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, board);
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: Soup'));
    await page.mouse.dblclick(x, y);
    await page.keyboard.press('Home');
    // One word, because browsers disagree about the end of a line that wraps behind the caret.
    await page.keyboard.type('Pea');
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('p of the day');

    release();

    await expect(fullField(page)).toHaveText('PeaSoup of the day');
    await expect(fullField(page)).toBeFocused();
  });

  test('BAR-02 AK4: with a text written in the list before the field is there should keep it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'List early');
    const before = await openBoardPage(mira, board);
    await writeNotes(before, 'Soup');
    await expect(statusLine(before, 'Saved')).toBeVisible();
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, board);
    await page.getByRole('banner').getByRole('button', { name: 'List', exact: true }).click();
    const list = page.getByRole('complementary', { name: 'List' });
    await list.locator('[data-entry]').filter({ hasText: 'Soup' }).press('F2');
    await page.keyboard.type(' of the day');
    await page.keyboard.press('Escape');

    release();

    await expect(list.locator('[data-entry]').filter({ hasText: 'Soup of the day' })).toBeFocused();
  });

  test('OBJ-01 AK3: with keys for formatting before the field is there should not reach the browser', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    await holdFieldBack(mira);
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Formatting'));
    await expect(plainField(page)).toBeFocused();

    const answered = await plainField(page).evaluate((field) =>
      ['b', 'i', 'u', 'k', 'c'].filter((key) => {
        const pressed = new KeyboardEvent('keydown', {
          key,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        });
        return !field.dispatchEvent(pressed);
      }),
    );

    expect(answered).toEqual(['b', 'i', 'u', 'k']);
  });

  test('BRD-03 AK1: with the field impossible to load should keep the text and try again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Second try');
    let isBroken = true;
    await mira.route('**/_nuxt/*.js', async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (isBroken && body.includes('ProseMirror')) await route.abort();
      else await route.fulfill({ response, body });
    });
    const page = await openBoardPage(mira, board);
    await expect(plainField(page)).toBeFocused();
    await page.keyboard.type('Still here');
    await expect(page.getByText('The editor could not be loaded.')).toBeVisible();
    await expect(plainField(page)).toHaveValue('Still here');

    isBroken = false;
    await page.getByRole('button', { name: 'Try again' }).click();

    await expect.poll(() => savedText(page, board)).toBe('Still here');
    await expect(statusLine(page, 'Saved')).toBeVisible();
  });

  test('BRD-03 AK1, ZUS-04 AK1: with the network gone before the field has loaded should keep the board and the text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Gone too soon');
    let isGone = true;
    await mira.route('**/_nuxt/*.js', async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      const isLate = body.includes('ProseMirror') || body.includes('createHyphenator');
      if (isGone && isLate) await route.abort();
      else await route.fulfill({ response, body });
    });
    const page = await openBoardPage(mira, board);
    await expect(plainField(page)).toBeFocused();
    await page.keyboard.type('Half a sentence');
    await expect(page.getByText('The editor could not be loaded.')).toBeVisible();
    await expect(plainField(page)).toHaveValue('Half a sentence');

    isGone = false;
    await page.getByRole('button', { name: 'Try again' }).click();

    await expect.poll(() => savedText(page, board)).toBe('Half a sentence');
  });
});

import { expect, type Page } from '@playwright/test';
import { findInOverview, objectOn, openBoardPage } from '../board-page.ts';
import {
  fullField,
  holdCodeBack,
  holdFieldBack,
  pasteTooMuch,
  plainField,
} from '../first-field.ts';
import { boardIn, firstNote, hideBoards, hold } from '../first-sentence.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { savedText } from '../typing-together.ts';

const documentOf = /\/api\/boards\/[^/]+\/document/;

/** Where the words stand in the window, and how large. The canvas lays its field there enlarged. */
async function placeOf(page: Page): Promise<{ x: number; y: number; size: number }> {
  return page.locator('textarea').evaluate((field: HTMLTextAreaElement) => {
    const { left, top, width } = field.getBoundingClientRect();
    const { fontSize, paddingTop } = getComputedStyle(field);
    const scale = width / field.offsetWidth;
    return {
      x: left + width / 2,
      y: top + Number.parseFloat(paddingTop) * scale,
      size: Number.parseFloat(fontSize) * scale,
    };
  });
}

if (needsServer) {
  for (const delay of [0, 15, 40, 90]) {
    test(`BRD-03 AK1, Q-08: with a sentence typed at ${String(delay)} ms a key should have all of it on the board`, async ({
      signIn,
    }) => {
      const page = await (await signIn('mira')).newPage();
      await hideBoards(page);
      const sentence =
        'Summer party: who brings what, and who still has the 12 long tables? (Ask Jonas!)';
      await page.goto('/');
      await expect(firstNote(page)).toBeFocused();

      await page.keyboard.type(sentence, { delay });

      await expect(page).toHaveURL(/\/boards\//);
      await expect(fullField(page)).toHaveText(sentence);
      await expect(fullField(page)).toBeFocused();
      await expect.poll(() => savedText(page, boardIn(page))).toBe(sentence);
      await expect(objectOn(page, /^Note/)).toHaveCount(1);
    });
  }

  test('BRD-03 AK1: with the board there should leave the words where they were', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await hideBoards(page);
    await holdFieldBack(mira);
    const release = await hold(page, documentOf);
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();
    await page.keyboard.type('Summer party');
    const before = await placeOf(page);

    release();
    await expect(plainField(page)).toBeFocused();

    const after = await placeOf(page);
    expect(after.size).toBeCloseTo(before.size, 1);
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
    await expect(page.getByRole('button', { name: /zoom 100%/i })).toBeVisible();
  });

  test('BRD-03 AK1: with the font still on its way should leave the words where they are', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await hideBoards(page);
    await holdFieldBack(mira);
    const release = await hold(page, /figtree-latin-ext.*\.woff2/);
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();
    await page.keyboard.type('Summer party');
    const before = await placeOf(page);

    await expect(page.locator('textarea')).toHaveAccessibleName(/^Note/);

    expect(await placeOf(page)).toEqual(before);
    release();
    await expect(plainField(page)).toBeFocused();
  });

  test('BRD-03 AK1: with the font arriving last should keep the note and the words in sight', async ({
    signIn,
  }) => {
    const page = await (await signIn('mira')).newPage();
    await hideBoards(page);
    const release = await hold(page, /figtree-latin-ext.*\.woff2/);
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();
    await page.keyboard.type('Summer party');
    const field = page.locator('.first-sentence > textarea');
    await expect(field).toHaveAccessibleName(/^Note/);
    const sentence = 'Summer party on the roof, who brings what?';

    await page.keyboard.type(sentence.slice('Summer party'.length), { delay: 60 });

    await expect(field).toHaveValue(sentence);
    await expect(field).toBeFocused();
    await expect(page.locator('.first-sentence > .paper')).toBeVisible();
    release();
    await expect(fullField(page)).toHaveText(sentence);
    await expect(fullField(page)).toBeFocused();
    await expect.poll(() => savedText(page, boardIn(page))).toBe(sentence);
  });

  test('Q-08: with more pasted on the overview than a text can hold should say so and take nothing of it', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await hideBoards(page);
    const release = await hold(page, /\/api\/boards$/);
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();
    await page.keyboard.type('Plan');

    await pasteTooMuch(firstNote(page));

    await expect(page.getByText('A text can have up to 10,000 characters.')).toHaveCount(1);
    await expect(page).not.toHaveURL(/\/boards\//);
    release();
    await expect(fullField(page)).toHaveText('Plan');
  });

  test('BRD-02: with a first line should name the board after it, for everybody', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await hideBoards(page);
    const name = `Party ${crypto.randomUUID().slice(0, 8)}`;
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();

    await page.keyboard.type(`${name}\nWho brings what?`, { delay: 10 });

    await expect(page.getByRole('banner').getByText(name)).toBeVisible();
    const overview = await mira.newPage();
    await overview.goto('/');
    await findInOverview(overview, name);
  });

  test('Q-08: with a reload before the board has answered should go on with the text on one board', async ({
    signIn,
  }) => {
    const page = await (await signIn('mira')).newPage();
    await hideBoards(page);
    const created: string[] = [];
    page.on('response', (response) => {
      if (response.request().method() !== 'POST' || !response.url().endsWith('/api/boards')) return;
      created.push(response.request().headers()['idempotency-key'] ?? '');
    });
    let isHeld = true;
    await page.route('**/api/boards', (route) => {
      if (isHeld && route.request().method() === 'POST') return Promise.resolve();
      return route.continue();
    });
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();
    await page.keyboard.type('Bring ladders');

    isHeld = false;
    await page.reload();

    await expect(fullField(page)).toHaveText('Bring ladders');
    await expect(fullField(page)).toBeFocused();
    await page.keyboard.type(' and rope');
    await expect.poll(() => savedText(page, boardIn(page))).toBe('Bring ladders and rope');
    expect(created).toHaveLength(1);
  });

  test('Q-08: with a reload before the board has the text should go on where it was', async ({
    signIn,
  }) => {
    const page = await (await signIn('mira')).newPage();
    await hideBoards(page);
    const release = await hold(page, documentOf);
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();
    await page.keyboard.type('Bring ladders');
    await expect(page).toHaveURL(/\/boards\//);
    await page.keyboard.type(' and rope');

    await page.reload();
    release();

    await expect(fullField(page)).toHaveText('Bring ladders and rope');
    await expect(fullField(page)).toBeFocused();
    await expect.poll(() => savedText(page, boardIn(page))).toBe('Bring ladders and rope');
    await expect(objectOn(page, /^Note/)).toHaveCount(1);
  });

  test('Q-08: with the board left while it opens should keep the text off the next board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const other = await createBoard(mira, baseURL, 'Another board');
    const page = await openBoardPage(mira, other);
    await hideBoards(page);
    const release = await hold(page, documentOf);
    await page.getByRole('link', { name: 'To the overview' }).click();
    await firstNote(page).focus();
    await page.keyboard.type('Only for me');
    await expect(page.getByRole('application')).toBeVisible();
    const own = boardIn(page);
    // After a reload, the board has everything but the code that brings the text back.
    const code = await holdCodeBack(mira, 'first-sentence laid');
    await page.reload();
    release();
    await code.isWanted;

    await page.evaluate(() => {
      history.go(-2);
    });
    await expect(page).toHaveURL(new RegExp(other));
    // The address changes before the page does, and both boards have the same tools.
    await expect(page.getByRole('banner').getByText('Another board')).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
    code.release();

    await expect(page.getByRole('banner').getByText('Saved', { exact: true })).toBeAttached();
    await page.getByRole('button', { name: 'Note', exact: true }).click();
    await page.mouse.click(400, 300);
    await expect(fullField(page)).toBeFocused();
    await page.keyboard.type('For everybody');
    await expect.poll(() => savedText(page, other)).toBe('For everybody');
    await expect(objectOn(page, /^Note/)).toHaveCount(1);
    await page.goto(`/boards/${own}`);
    await expect.poll(() => savedText(page, own)).toBe('Only for me');
    await expect(fullField(page)).toHaveText('Only for me');
  });

  test('ZUS-05: with the board left before the full field is there should keep the last characters', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await hideBoards(page);
    const release = await holdFieldBack(mira);
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();
    await page.keyboard.type('Bring ladders');
    await expect(plainField(page)).toBeFocused();
    const own = boardIn(page);
    await page.keyboard.type(' and rope');

    await page.getByRole('link', { name: 'To the overview' }).click();
    await expect(firstNote(page)).toBeVisible();
    await expect(plainField(page)).toHaveCount(0);
    await page.goto(`/boards/${own}`);
    release();

    await expect.poll(() => savedText(page, own)).toBe('Bring ladders and rope');
    await expect(objectOn(page, /^Note/)).toHaveCount(1);
  });

  test('Q-08: with a menu opened before the board is there should keep the text and the menu', async ({
    signIn,
  }) => {
    const page = await (await signIn('mira')).newPage();
    await hideBoards(page);
    const release = await hold(page, documentOf);
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();
    await page.keyboard.type('Bring ladders');
    // The address changes before the page does.
    await expect(page.getByRole('application')).toBeVisible();
    await page.getByRole('button', { name: 'Mira Sandhoff, settings' }).click();
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
    await expect(signOut).toBeVisible();

    release();

    await expect.poll(() => savedText(page, boardIn(page))).toBe('Bring ladders');
    await expect(signOut).toBeVisible();
  });
}

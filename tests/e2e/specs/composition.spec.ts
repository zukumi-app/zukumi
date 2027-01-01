import { expect } from '@playwright/test';
import {
  centerOf,
  clickObject,
  objectOn,
  openBoardPage,
  pasteInto,
  statusLine,
  writingField,
} from '../board-page.ts';
import { fullField, holdFieldBack, plainField } from '../first-field.ts';
import { boardIn, firstNote, hideBoards, hold } from '../first-sentence.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { heading, INVISIBLE, test as withMarkdown, writeDocument } from '../text-forms.ts';
import { expectShown, savedText } from '../typing-together.ts';

if (needsServer) {
  test('SPR-06: with Enter choosing characters in the name of a board should go on with the name', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Name'));
    const name = page.getByRole('textbox', { name: 'Name of the board' });
    await name.click();
    const input = await mira.newCDPSession(page);
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229 };

    await input.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    await input.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...enter });
    await input.send('Input.insertText', { text: '日本' });
    await input.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });

    await expect(name).toBeFocused();
    await expect(name).toHaveValue('日本');
    await page.keyboard.press('Enter');
    await expect(name).not.toBeFocused();
  });

  test('OBJ-01 AK2, AK4: with someone else typing during a composition should keep both and not end it', async ({
    signIn,
    baseURL,
  }) => {
    const owner = await signIn('mira');
    const other = await signIn('aylin');
    const board = await createBoard(owner, baseURL, 'Composition', other);
    const mira = await openBoardPage(owner, board);
    await expect(writingField(mira)).toBeFocused();
    await mira.keyboard.type('Hallo');
    await expect(statusLine(mira, 'Saved')).toBeVisible();
    const aylin = await openBoardPage(other, board);
    const { x, y } = await centerOf(objectOn(aylin, /: Hallo\b/));
    await aylin.mouse.dblclick(x, y);
    await expect(writingField(aylin)).toBeFocused();
    const input = await owner.newCDPSession(mira);

    await input.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    await expectShown(aylin, 'Halloに');
    await aylin.keyboard.press('ControlOrMeta+ArrowLeft');
    await aylin.keyboard.type('Aylin: ');
    await expect.poll(() => savedText(mira, board)).toContain('Aylin: ');
    await input.send('Input.imeSetComposition', {
      text: 'にほん',
      selectionStart: 3,
      selectionEnd: 3,
    });
    await input.send('Input.insertText', { text: '日本' });

    await expect.poll(() => savedText(mira, board)).toBe('Aylin: Hallo日本');
    await expectShown(mira, 'Aylin: Hallo日本');
  });

  test('OBJ-01 AK4, Q-08: with an input method composing should take over only afterwards', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Composing');
    const release = await holdFieldBack(mira);
    const page = await openBoardPage(mira, board);
    await expect(plainField(page)).toBeFocused();
    const input = await mira.newCDPSession(page);
    await input.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });

    const loaded = page.waitForResponse('**/_nuxt/*.js');
    release();
    await loaded;
    await input.send('Input.imeSetComposition', {
      text: 'にほん',
      selectionStart: 3,
      selectionEnd: 3,
    });
    await expect(plainField(page)).toBeFocused();
    await input.send('Input.insertText', { text: '日本' });

    await expect(fullField(page)).toHaveText('日本');
    await expect.poll(() => savedText(page, board)).toBe('日本');
  });

  test('OBJ-01 AK4, Q-08: with an input method composing while the board opens should not end it', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await hideBoards(page);
    const release = await hold(page, /\/api\/boards\/[^/]+\/document/);
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();
    const input = await mira.newCDPSession(page);
    const compose = (text: string): Promise<unknown> =>
      input.send('Input.imeSetComposition', {
        ...{ text, selectionStart: text.length, selectionEnd: text.length },
      });
    await compose('な');
    await input.send('Input.insertText', { text: '夏' });
    await compose('ま');
    await expect(page).toHaveURL(/\/boards\//);
    await compose('まつ');

    release();
    await expect(plainField(page)).toBeFocused();
    await compose('まつり');
    await input.send('Input.insertText', { text: '祭り' });

    await expect(fullField(page)).toHaveText('夏祭り');
    await expect.poll(() => savedText(page, boardIn(page))).toBe('夏祭り');
  });

  withMarkdown(
    'OBJ-01 AK4: with a document in Markdown selected should show its characters while composing, and keep the word once',
    async ({ board: { page } }) => {
      await writeDocument(page);
      await expect(heading(page)).toBeAttached();
      await page.keyboard.press('Escape');
      await clickObject(page, /^Text: Party/);
      await expect(page.locator('[data-waiting]')).toBeFocused();
      const input = await page.context().newCDPSession(page);

      await input.send('Input.imeSetComposition', {
        ...{ text: 'に', selectionStart: 1, selectionEnd: 1 },
      });
      await expect(writingField(page)).toHaveText('# Partyに');
      await expect(writingField(page)).not.toHaveCSS('color', INVISIBLE);
      await input.send('Input.insertText', { text: '日本' });

      await expect(writingField(page)).toHaveText('# Party日本');
      await expect.poll(() => savedText(page, boardIn(page))).toBe('# Party日本');
      await page.keyboard.press('Escape');
      await clickObject(page, /^Text: Party日本/);
      await expect(heading(page, 'Party日本')).toHaveCount(1);
    },
  );

  test('OBJ-01 AK4: with a full text and more composed than fits should keep what was marked', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Full text');
    const page = await openBoardPage(mira, board);
    await expect(writingField(page)).toBeFocused();
    const full = `${'a'.repeat(9_999)}b`;
    await pasteInto(page, full);
    await expect(writingField(page)).toHaveText(full);
    const input = await mira.newCDPSession(page);
    const process = { key: 'Process', code: 'KeyN', windowsVirtualKeyCode: 229 };

    await page.keyboard.press('Shift+ArrowLeft');
    await input.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...process });
    await input.send('Input.insertText', { text: '日本' });
    await input.send('Input.dispatchKeyEvent', { type: 'keyUp', ...process });

    await expect(page.getByText('A text can have up to 10,000 characters.')).toBeVisible();
    await expect(writingField(page)).toHaveText(full);
    await expect.poll(() => savedText(page, board)).toBe(full);
  });

  test('OBJ-01 AK4: with half a character on the overview should wait with the board', async ({
    signIn,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await hideBoards(page);
    await page.goto('/');
    await expect(firstNote(page)).toBeFocused();
    const input = await mira.newCDPSession(page);
    const created: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST') created.push(request.url());
    });

    await input.send('Input.imeSetComposition', {
      ...{ text: 'zhongwen', selectionStart: 8, selectionEnd: 8 },
    });
    const whileComposing = [...created];
    await input.send('Input.insertText', { text: '中文' });

    await expect(fullField(page)).toHaveText('中文');
    expect(whileComposing).toEqual([]);
  });
}

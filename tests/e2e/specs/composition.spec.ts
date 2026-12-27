import { expect } from '@playwright/test';
import { centerOf, objectOn, openBoardPage, statusLine, writingField } from '../board-page.ts';
import { fullField, holdFieldBack, plainField } from '../first-field.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { expectShown, savedText } from '../typing-together.ts';

if (needsServer) {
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
}

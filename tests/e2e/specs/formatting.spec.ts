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
import { darknessIn } from '../pixels.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { savedLines } from '../typing-together.ts';

const tools = (page: Page) => page.getByRole('toolbar', { name: 'Text formatting' });

async function openNote(context: BrowserContext, baseURL?: string): Promise<[Page, string]> {
  const board = await createBoard(context, baseURL, 'Formatting');
  const page = await openBoardPage(context, board);
  await expect(writingField(page)).toBeFocused();
  return [page, board];
}

/** Where the words of an item stand in the open field. */
async function wordsBox(page: Page, text: string) {
  const box = await writingField(page).locator('.run').getByText(text).boundingBox();
  if (box === null) throw new Error('The item is not visible');
  return box;
}

/** The saved items of the only list, and whether they are done. */
async function itemsOn(page: Page, board: string): Promise<unknown[][]> {
  const lines = await savedLines(page, board);
  return lines.map(({ attrs, content = [] }) => [
    content.map(({ text }) => text).join(''),
    attrs?.['checked'],
  ]);
}

if (needsServer) {
  test('OBJ-01 AK3: with words marked should make them bold by key and by button', async ({
    signIn,
    baseURL,
  }) => {
    const [page, board] = await openNote(await signIn('mira'), baseURL);
    await page.keyboard.type('one two');
    await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft');
    await page.keyboard.press('ControlOrMeta+b');
    await tools(page).getByRole('button', { name: 'Italic' }).click();

    await expect(tools(page).getByRole('button', { name: 'Bold' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // The button has left the caret in the text.
    await expect(writingField(page)).toBeFocused();
    await expect
      .poll(async () => (await savedLines(page, board))[0]?.content?.at(-1)?.marks)
      .toEqual([{ type: 'bold' }, { type: 'italic' }]);
  });

  test('OBJ-01 AK3, NOT-05 AK1: with Tab in a list should indent the line and add no other note', async ({
    signIn,
    baseURL,
  }) => {
    const [page, board] = await openNote(await signIn('mira'), baseURL);

    await page.keyboard.type('- one');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('two');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('three');

    await expect
      .poll(() => savedLines(page, board))
      .toEqual([
        {
          type: 'paragraph',
          attrs: { list: 'bullet', level: 0 },
          content: [{ type: 'text', text: 'one' }],
        },
        {
          type: 'paragraph',
          attrs: { list: 'bullet', level: 1 },
          content: [{ type: 'text', text: 'two' }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'three' }] },
      ]);
    await expect(objectOn(page, /^Note/)).toHaveCount(1);
  });

  test('OBJ-01 AK3: with a box pressed on the board should tick the item and open it again', async ({
    signIn,
    baseURL,
  }) => {
    const [page, board] = await openNote(await signIn('mira'), baseURL);
    await page.keyboard.type('[] Milk');
    const words = await writingField(page).locator('.run, .line-end').first().boundingBox();
    if (words === null) throw new Error('The item is not visible');
    // The box stands ahead of the words. Letters are a little lower than their line is high.
    const box = [words.x - words.height * 0.67, words.y + words.height / 2] as const;
    await page.keyboard.press('Escape');
    await expect(writingField(page)).toHaveCount(0);
    const isTicked = async () => (await savedLines(page, board))[0]?.attrs?.['checked'];
    await expect.poll(isTicked).toBe(false);

    await page.mouse.click(...box);
    await expect.poll(isTicked).toBe(true);
    await page.mouse.click(...box);

    await expect.poll(isTicked).toBe(false);
    expect((await savedLines(page, board))[0]?.content).toEqual([{ type: 'text', text: 'Milk' }]);
  });

  test('OBJ-01 AK3: with an item added ahead while a box is pressed should tick no other', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Formatting', aylin);
    const page = await openBoardPage(mira, board);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('[] Milk');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Eggs');
    const words = await wordsBox(page, 'Eggs');
    const box = [words.x - words.height * 0.67, words.y + words.height / 2] as const;
    const firstLine = await wordsBox(page, 'Milk');
    await page.keyboard.press('Escape');
    await expect(writingField(page)).toHaveCount(0);
    const items = () => itemsOn(page, board);
    // Shows that the pointer really is on the box of the second item.
    await page.mouse.click(...box);
    await expect.poll(items).toEqual([
      ['Milk', false],
      ['Eggs', true],
    ]);
    await page.mouse.click(...box);
    await expect.poll(items).toEqual([
      ['Milk', false],
      ['Eggs', false],
    ]);
    const other = await openBoardPage(aylin, board);
    await clickObject(other, /Milk/);
    await other.keyboard.press('Enter');
    await expect(writingField(other)).toBeFocused();
    const first = await wordsBox(other, 'Milk');
    await other.mouse.click(first.x + 1, first.y + first.height / 2);

    await page.mouse.down();
    // While a pointer is down, only the drawing tells that the item has moved. The new one is empty.
    const upperHalf = { ...firstLine, height: firstLine.height / 2 };
    const darkness = () => darknessIn(page, upperHalf);
    await expect.poll(darkness).toBeGreaterThan(100);
    await other.keyboard.press('Enter');
    await expect.poll(darkness).toBeLessThan(40);
    await page.mouse.up();
    // What is written afterwards reaches the server behind a tick.
    await clickObject(page, /Milk/);
    await page.keyboard.press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('!');

    await expect.poll(items).toEqual([
      ['', false],
      ['Milk', false],
      ['Eggs!', false],
    ]);
  });

  test('OBJ-01 AK3: with a link should ask for the address and refuse what is none', async ({
    signIn,
    baseURL,
  }) => {
    const [page, board] = await openNote(await signIn('mira'), baseURL);
    await page.keyboard.type('here');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+k');
    const address = tools(page).getByRole('textbox', { name: 'Web or email address' });
    await expect(address).toBeFocused();

    await page.keyboard.type('javascript:alert(1)');
    await page.keyboard.press('Enter');
    await expect(tools(page).getByRole('alert')).toBeVisible();
    await address.fill('example.org');
    await page.keyboard.press('Enter');

    await expect(writingField(page)).toBeFocused();
    await expect
      .poll(async () => (await savedLines(page, board))[0]?.content)
      .toEqual([
        {
          type: 'text',
          text: 'here',
          marks: [{ type: 'link', attrs: { href: 'https://example.org' } }],
        },
      ]);
  });

  test('OBJ-01 AK6, AK7: with text from another program should keep lists and marks and run nothing', async ({
    signIn,
    baseURL,
  }) => {
    const [page, board] = await openNote(await signIn('mira'), baseURL);
    const alerts: string[] = [];
    page.on('dialog', (dialog) => {
      alerts.push(dialog.message());
      void dialog.dismiss();
    });

    await pasteInto(
      page,
      'one two',
      '<ul><li>one<script>alert(1)</script></li><li style="color:red"><b>two</b>' +
        '<img src="x" onerror="alert(2)"><a href="javascript:alert(3)">!</a></li></ul>',
    );

    const attrs = { list: 'bullet', level: 0 };
    await expect
      .poll(() => savedLines(page, board))
      .toEqual([
        { type: 'paragraph', attrs, content: [{ type: 'text', text: 'one' }] },
        {
          type: 'paragraph',
          attrs,
          content: [
            { type: 'text', text: 'two', marks: [{ type: 'bold' }] },
            { type: 'text', text: '!' },
          ],
        },
      ]);
    expect(alerts).toEqual([]);
  });

  test('OBJ-01 AK4: with one person marking while the other writes should keep both', async ({
    signIn,
    baseURL,
  }) => {
    const owner = await signIn('mira');
    const other = await signIn('aylin');
    const board = await createBoard(owner, baseURL, 'Formatting together', other);
    const mira = await openBoardPage(owner, board);
    await expect(writingField(mira)).toBeFocused();
    await mira.keyboard.type('Hallo');
    await expect(statusLine(mira, 'Saved')).toBeVisible();
    const aylin = await openBoardPage(other, board);
    const { x, y } = await centerOf(objectOn(aylin, /: Hallo\b/));
    await aylin.mouse.dblclick(x, y);
    await expect(writingField(aylin)).toBeFocused();
    await aylin.keyboard.press('ControlOrMeta+ArrowRight');
    await mira.keyboard.press('ControlOrMeta+a');

    await Promise.all([
      mira.keyboard.press('ControlOrMeta+b'),
      aylin.keyboard.type(' und du', { delay: 60 }),
    ]);

    await expect
      .poll(async () => {
        const [line] = await savedLines(mira, board);
        const parts = line?.content ?? [];
        return [
          parts.map(({ text }) => text).join(''),
          parts[0]?.text.startsWith('Hallo'),
          parts[0]?.marks,
        ];
      })
      .toEqual(['Hallo und du', true, [{ type: 'bold' }]]);
    await expect(writingField(aylin).locator('strong').first()).toHaveText(/^Hallo/);
  });

  test('ZFL-12: with F6 while writing should lead to the tools and Escape back to the text', async ({
    signIn,
    baseURL,
  }) => {
    const [page] = await openNote(await signIn('mira'), baseURL);
    await page.keyboard.type('one');

    await page.keyboard.press('F6');
    await expect(tools(page).getByRole('button', { name: 'Bold' })).toBeFocused();
    await page.keyboard.press('Escape');

    await expect(writingField(page)).toBeFocused();
  });
}

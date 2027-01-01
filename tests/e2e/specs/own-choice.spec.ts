import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { objectsIn } from '../answers.ts';
import { clickObject, objectOn, showBoard, tooSmall, writingField } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { savedLines } from '../typing-together.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const tools = (page: Page): Locator => page.getByRole('toolbar', { name: 'Text formatting' });

async function openAt(
  context: BrowserContext,
  board: string,
  level: 'simple' | 'advanced',
): Promise<Page> {
  const page = await context.newPage();
  await ownPreferences(page, { level });
  return showBoard(page, board);
}

const mixOwn = (page: Page): Promise<void> =>
  page.getByRole('button', { name: 'Own colour', exact: true }).click();

/** A board with one note that is no longer being written in. */
async function writeNote(page: Page, text: string): Promise<void> {
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, /^Note/)).toBeVisible();
}

if (needsServer) {
  test('with a colour typed as a code should paint the note, keep it and offer it again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Own colour');
    const page = await openAt(mira, board, 'advanced');
    await writeNote(page, 'Lend ladders');
    await clickObject(page, /^Note/);
    await bar(page).getByRole('button', { name: 'Colour', exact: true }).click();
    await mixOwn(page);
    const code = page.getByRole('textbox', { name: 'Colour code' });

    await code.fill('no colour');
    await code.press('Enter');
    await expect(page.getByRole('alert')).toContainText('six characters');
    await code.fill('36C');
    await code.press('Enter');

    await expect
      .poll(async () => {
        const saved = await objectsIn(await mira.request.get(`/api/boards/${board}/document`));
        return saved.map(({ props }) => props['color']);
      })
      .toEqual([`#3366cc`]);
    await page.getByRole('button', { name: 'Own colours' }).click();
    await expect(
      page
        .getByRole('group', { name: 'Own colours' })
        .getByRole('button', { name: '#3366cc', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  test('with an own colour being mixed should have the picker and its code within the panel', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openAt(mira, await createBoard(mira, baseURL, 'Width'), 'advanced');
    await writeNote(page, 'Lend ladders');
    await clickObject(page, /^Note/);
    await bar(page).getByRole('button', { name: 'Colour', exact: true }).click();
    await mixOwn(page);
    await expect(page.getByRole('slider', { name: 'Hue' })).toBeVisible();

    const panel = await page.getByRole('dialog').boundingBox();
    if (panel === null) throw new Error('There is no panel');
    for (const inside of [
      page.getByRole('slider', { name: 'Saturation' }),
      page.getByRole('textbox', { name: 'Colour code' }),
    ]) {
      const part = await inside.boundingBox();
      if (part === null) throw new Error('A part of the picker is missing');
      expect(part.x).toBeGreaterThanOrEqual(panel.x);
      expect(part.x + part.width).toBeLessThanOrEqual(panel.x + panel.width);
    }
  });

  test('with another size and colour chosen should still tell the usual ones', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openAt(mira, await createBoard(mira, baseURL, 'Usual'), 'advanced');
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    await page.mouse.click(300, 300);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('one');
    const size = tools(page).getByRole('button', { name: /^Text size/ });
    const usual = page.getByRole('button', { name: '26, default', exact: true });
    await size.click();
    await expect(usual).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: '40', exact: true }).click();
    await size.click();
    await expect(usual).toHaveAttribute('aria-pressed', 'false');
    await expect(usual).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await size.click();

    await tools(page).getByRole('button', { name: 'Text colour', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Ink, default', exact: true })).toBeVisible();
  });

  test('with a colour dragged should show it at once, save it once and take it off the list', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Dragged colour');
    const page = await openAt(mira, board, 'advanced');
    await writeNote(page, 'Lend ladders');
    await clickObject(page, /^Note/);
    await bar(page).getByRole('button', { name: 'Colour', exact: true }).click();
    await mixOwn(page);
    // The panel finds its place only when the picker is there.
    await page.getByRole('slider', { name: 'Hue' }).hover();
    const area = await page.getByRole('slider', { name: 'Saturation' }).boundingBox();
    if (area === null) throw new Error('There is no area');

    await page.mouse.move(area.x + 10, area.y + 10);
    await page.mouse.down();
    for (const x of [40, 90, 140]) await page.mouse.move(area.x + x, area.y + 20);
    await expect(objectOn(page, /^Note, #/)).toBeVisible();
    await page.mouse.up();

    await page.getByRole('button', { name: 'Own colours' }).click();
    const own = page.getByRole('group', { name: 'Own colours' });
    const color = own.locator('[aria-keyshortcuts]');
    await expect(color).toHaveCount(1);
    await color.focus();
    await page.keyboard.press('Delete');
    await expect(color).toHaveCount(0);
    await expect(objectOn(page, /^Note, #/)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(objectOn(page, /^Note, Straw/)).toBeVisible();
  });

  test('with the simple level should offer only the usual colours, but show the others', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Two levels');
    const first = await openAt(mira, board, 'advanced');
    await writeNote(first, 'Lend ladders');
    await clickObject(first, /^Note/);
    await bar(first).getByRole('button', { name: 'Colour', exact: true }).click();
    await mixOwn(first);
    await first.getByRole('textbox', { name: 'Colour code' }).fill('3366cc');
    await first.keyboard.press('Enter');

    const page = await openAt(mira, board, 'simple');
    await clickObject(page, /^Note, #3366cc/i);
    await bar(page).getByRole('button', { name: 'Colour', exact: true }).click();

    await expect(page.getByRole('group', { name: 'Colour', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Own colour', exact: true })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Colour code' })).toHaveCount(0);
  });

  test('with the simple level should change the size of a whole text while writing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Size while writing');
    const page = await openAt(mira, board, 'simple');
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    await page.mouse.click(300, 300);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Lend');

    await tools(page)
      .getByRole('button', { name: /^Text size/ })
      .click();
    await page.getByRole('button', { name: '56', exact: true }).click();
    await page.keyboard.type(' ladders');

    await expect
      .poll(async () => {
        const saved = await objectsIn(await mira.request.get(`/api/boards/${board}/document`));
        return saved.map(({ props }) => props['fontSize']);
      })
      .toEqual([56]);
    await expect(objectOn(page, 'Text: Lend ladders')).toBeVisible();
  });

  test('with some words marked should give only them a size and a colour', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Marked words');
    const page = await openAt(mira, board, 'advanced');
    // A note would make both sizes smaller again to fit them in.
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    await page.mouse.click(300, 300);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('one two');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');

    await tools(page)
      .getByRole('button', { name: /^Text size/ })
      .click();
    await page.getByRole('textbox', { name: 'Own size' }).fill('144');
    await page.keyboard.press('Enter');
    await expect(tools(page).getByRole('button', { name: 'Text size: 144' })).toBeVisible();
    await tools(page).getByRole('button', { name: 'Text colour' }).click();
    await mixOwn(page);
    await page.getByRole('textbox', { name: 'Colour code' }).fill('3366cc');
    await page.keyboard.press('Enter');

    await expect
      .poll(async () =>
        (await savedLines(page, board))[0]?.content?.map(({ text, marks = [] }) => [
          text,
          marks.map(({ type }) => type),
        ]),
      )
      .toEqual([
        ['one ', []],
        ['two', ['color', 'size']],
      ]);
    // Whoever has chosen goes on writing.
    await expect(writingField(page)).toBeFocused();
  });

  test('with a size changed step by step while writing should keep the panel and the marked words', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Step by step');
    const page = await openAt(mira, board, 'advanced');
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    await page.mouse.click(300, 300);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('one two');
    await page.keyboard.press('ControlOrMeta+a');
    const button = tools(page).getByRole('button', { name: /^Text size/ });
    const size = page.getByRole('textbox', { name: 'Own size' });
    const reset = page.getByRole('button', { name: 'Default', exact: true });
    await button.click();
    await expect(reset).toHaveAttribute('aria-disabled', 'true');

    await expect(size).toBeFocused();
    await size.press('ArrowUp');
    await expect(size).toHaveValue('27');
    await size.press('Shift+ArrowUp');
    await expect(size).toHaveValue('37');
    await expect(size).toBeFocused();
    await reset.click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(button).toHaveAccessibleName('Text size: 26');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('three');
    await expect(writingField(page)).toHaveText('three');
  });

  test('with one panel open should open the next one with a single click', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openAt(mira, await createBoard(mira, baseURL, 'One click'), 'advanced');
    await writeNote(page, 'Lend ladders');
    await clickObject(page, /^Note/);
    const sizes = page.getByRole('dialog').getByRole('group', { name: 'Text size' });
    await bar(page)
      .getByRole('button', { name: /^Text size/ })
      .click();
    await expect(sizes).toBeVisible();

    await bar(page).getByRole('button', { name: 'Colour', exact: true }).click();

    await expect(page.getByRole('dialog').getByRole('button', { name: 'Mint' })).toBeVisible();
    await expect(sizes).toHaveCount(0);
    await page.getByRole('dialog').getByRole('button', { name: 'Mint' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(objectOn(page, /^Note, Mint/)).toHaveCount(1);
  });

  test('on a touch screen should offer every choice large enough for a finger', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const tablet = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 1024, height: 768 },
    });
    const page = await openAt(tablet, await createBoard(mira, baseURL, 'Fingers'), 'advanced');
    await writeNote(page, 'Lend ladders');
    await clickObject(page, /^Note/);
    await bar(page).getByRole('button', { name: 'Colour', exact: true }).click();
    await mixOwn(page);
    await expect(page.getByRole('textbox', { name: 'Colour code' })).toBeVisible();

    expect(await tooSmall(page, 44)).toEqual([]);
    await tablet.close();
  });
}

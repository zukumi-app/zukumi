import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  expectAt,
  clickObject,
  leaveFirstNote,
  openBoardSettings,
  objectOn,
  openBoardPage,
  pasteInto,
  statusLine,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { selectOption } from '../fixtures.ts';
import { speak } from '../language.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { savedText } from '../typing-together.ts';

if (needsServer) {
  test('BRD-03 AK1: with an empty board should write into a note with the first character', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.type('Bring a ladder');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: Bring a ladder')).toBeVisible();
    await page.reload();
    await expect(objectOn(page, 'Note, Straw: Bring a ladder')).toBeVisible();
  });

  test('NOT-05 AK1: with Tab should lead on to the next note on the right', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));

    await writeNotes(page, 'One', 'Two', 'Three');

    const one = await centerOf(objectOn(page, 'Note, Straw: One'));
    // Two notes of 200 with a gap of 20 lie between the middles.
    await expectAt(objectOn(page, 'Note, Straw: Three'), one.x + 440, one.y);
  });

  test('ZUS-01 AK1: with one person writing should show the text to the other', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Writing', aylin);
    const page = await openBoardPage(mira, board);
    const other = await openBoardPage(aylin, board);

    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Seen by both');

    await expect(objectOn(other, 'Note, Straw: Seen by both')).toBeVisible();
    // The invitation of the other person has made room for the first note.
    await expect(writingField(other)).toHaveCount(0);
  });

  test('ZFL-13 AK1: with undo after writing should take back the text and repeat it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));
    await writeNotes(page, 'One', 'Two');

    await page.keyboard.press('ControlOrMeta+z');
    await expect(objectOn(page, 'Note, Straw: Two')).toHaveCount(0);
    await expect(objectOn(page, 'Note, Straw: empty')).toBeVisible();

    await page.keyboard.press('ControlOrMeta+Shift+z');

    await expect(objectOn(page, 'Note, Straw: Two')).toBeVisible();
  });

  test('with a note clicked and a character typed should go on writing at its end', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));
    await writeNotes(page, 'One', 'Two');
    await clickObject(page, 'Note, Straw: One');
    // From here on the first character continues the text.
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.type('s and more');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: Ones and more')).toBeVisible();
  });

  test('with a text just opened and the caret sent to its beginning should go on writing there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Beginning'));
    await writeNotes(page, 'One');
    const toBeginning = process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home';

    // All at once, faster than the editor trusts a caret there by itself.
    await page.keyboard.press('Enter');
    await page.keyboard.press(toBeginning);
    await page.keyboard.type('No');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: NoOne')).toBeVisible();
  });

  test('with a note clicked and Delete pressed should delete it instead of writing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));
    await writeNotes(page, 'One', 'Two');
    await clickObject(page, 'Note, Straw: One');
    // From here on the first character continues the text.
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.press('Delete');

    await expect(objectOn(page, 'Note, Straw: One')).toHaveCount(0);
    await expect(page.getByText('1 object deleted.')).toBeVisible();
  });

  test('ZUS-01 AK4: with the note deleted by someone else should keep the text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Writing', aylin);
    const page = await openBoardPage(mira, board);
    const other = await openBoardPage(aylin, board);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Important');
    await expect(objectOn(other, 'Note, Straw: Important')).toBeVisible();

    await clickObject(other, 'Note, Straw: Important');
    await other.keyboard.press('Delete');

    await expect(writingField(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Something was not saved' }).click();
    await expect(page.getByRole('dialog')).toContainText('Important');
  });

  test('OBJ-01 AK7: with formatted text pasted should keep only its characters', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));

    await pasteInto(page, 'Bold', '<b>Bold</b><img src="x">');

    await expect(writingField(page)).toHaveText('Bold');
    await expect(writingField(page).locator('b, img')).toHaveCount(0);
  });

  for (const { name, touch } of [
    { name: 'a wide window', touch: null },
    { name: 'a touch screen', touch: { width: 390, height: 844 } },
  ]) {
    test(`OBJ-01 AK1: with a text on ${name} growing below the lower edge should keep object, text and caret together`, async ({
      signIn,
      baseURL,
      browser,
    }) => {
      const mira = await signIn('mira');
      const context = await browser.newContext({
        baseURL: baseURL ?? '',
        hasTouch: touch !== null,
        locale: 'en-GB',
        storageState: await mira.storageState(),
        viewport: touch ?? { width: 1280, height: 720 },
      });
      const page = await openBoardPage(context, await createBoard(mira, baseURL, 'Long text'));
      await leaveFirstNote(page);
      await page.getByRole('button', { name: 'Text', exact: true }).click();
      await page.mouse.click(150, 450);
      await expect(writingField(page)).toBeFocused();

      for (let line = 1; line <= 16; line += 1) {
        await page.keyboard.type(`Line ${String(line)}`);
        await page.keyboard.press('Enter');
      }
      await page.keyboard.type('End');

      const field = writingField(page);
      await expect
        .poll(async () => {
          const [object, text] = [
            await objectOn(page, /Line 1/).boundingBox(),
            await field.boundingBox(),
          ];
          return Math.abs((object?.y ?? 0) - (text?.y ?? Number.NaN));
        })
        .toBeLessThan(3);
      const last = await field.getByText('End', { exact: true }).boundingBox();
      const lowest =
        touch === null
          ? 720
          : ((await page.getByRole('button', { name: 'Done', exact: true }).boundingBox())?.y ?? 0);
      expect((last?.y ?? Number.NaN) + (last?.height ?? 0)).toBeLessThanOrEqual(lowest);
      await context.close();
    });
  }

  for (const { name, change } of [
    {
      name: 'the phone turned',
      change: (page: Page) => page.setViewportSize({ width: 844, height: 390 }),
    },
    {
      name: 'the keyboard opening',
      // No browser under test shows a real one.
      change: (page: Page) =>
        page.evaluate(() => {
          const viewport = globalThis.visualViewport;
          if (viewport === null) throw new Error('This browser has no visual viewport');
          Object.defineProperty(viewport, 'height', { configurable: true, value: 450 });
          viewport.dispatchEvent(new Event('resize'));
        }),
    },
  ]) {
    test(`NOT-05 AK4: with ${name} while somebody writes should keep note and text together above the bar`, async ({
      signIn,
      baseURL,
      browser,
    }) => {
      const mira = await signIn('mira');
      const phone = await browser.newContext({
        baseURL: baseURL ?? '',
        hasTouch: true,
        locale: 'en-GB',
        storageState: await mira.storageState(),
        viewport: { width: 390, height: 844 },
      });
      const page = await openBoardPage(phone, await createBoard(mira, baseURL, 'Turned'));
      await expect(writingField(page)).toBeFocused();
      await page.keyboard.type('Ladder');
      const done = page.getByRole('button', { name: 'Done', exact: true });
      await expect(done).toBeVisible();

      await change(page);
      await page.keyboard.type(' stands');

      const note = objectOn(page, /Ladder/);
      await expect
        .poll(async () => {
          const [paper, field, bar] = [
            await centerOf(note),
            await centerOf(writingField(page)),
            await done.boundingBox(),
          ];
          const isAbove = field.y < (bar?.y ?? 0);
          return isAbove && Math.hypot(paper.x - field.x, paper.y - field.y) < 24;
        })
        .toBe(true);
      await expect(note).toBeInViewport({ ratio: 1 });
      await phone.close();
    });
  }

  test('NOT-05 AK4: with a mouse taken after writing by touch should have the whole canvas for the next text', async ({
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
      viewport: { width: 1180, height: 820 },
    });
    const page = await openBoardPage(tablet, await createBoard(mira, baseURL, 'Two ways'));
    const heightBelow = () =>
      page.evaluate(() => {
        const [canvas, field] = ['[data-area=canvas]', '.writing-page'].map((part) =>
          document.querySelector(part)?.getBoundingClientRect(),
        );
        return (canvas?.bottom ?? Number.NaN) - (field?.bottom ?? Number.NaN);
      });
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Ladder');
    const done = page.getByRole('button', { name: 'Done', exact: true });
    await expect(done).toBeVisible();
    await expect.poll(heightBelow).toBeGreaterThan(40);
    await done.tap();
    await expect(writingField(page)).toHaveCount(0);
    // What the browser does with a mouse at hand. Only one browser lets a test change that for real.
    await page.addStyleTag({ content: '.bar.fixed { display: none !important; }' });

    await clickObject(page, /^Note, Straw: Ladder/);
    await page.keyboard.press('Enter');

    await expect(writingField(page)).toBeFocused();
    await expect.poll(heightBelow).toBe(0);
    await tablet.close();
  });

  test('NOT-05 AK4: with a touch screen should offer next note, colour and done above the keyboard', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Touch');
    await writeNotes(await openBoardPage(mira, board), 'One');
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      isMobile: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 844 },
    });
    const page = await openBoardPage(phone, board);
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: One'));
    await page.touchscreen.tap(x, y);
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    await page.touchscreen.tap(x, y);
    await expect(writingField(page)).toBeFocused();
    // As if a keyboard took the lower part of the screen. No browser under test shows a real one.
    await page.evaluate(() => {
      const viewport = globalThis.visualViewport;
      if (viewport === null) throw new Error('This browser has no visual viewport');
      Object.defineProperty(viewport, 'height', { configurable: true, value: 500 });
      viewport.dispatchEvent(new Event('resize'));
    });
    for (const name of ['Next note', 'Mint', 'Done']) {
      const lowerEdge = async () => {
        const box = await page.getByRole('button', { name, exact: true }).boundingBox();
        return box === null ? Number.NaN : box.y + box.height;
      };
      await expect.poll(lowerEdge).toBeLessThanOrEqual(500);
    }

    await page.getByRole('button', { name: 'Mint' }).tap();
    await expect(writingField(page)).toBeFocused();
    await page.getByRole('button', { name: 'Next note' }).tap();
    await page.keyboard.type('Two');
    await page.getByRole('button', { name: 'Done' }).tap();

    await expect(writingField(page)).toHaveCount(0);
    await expect(objectOn(page, 'Note, Mint: One')).toHaveCount(1);
    await expect(objectOn(page, 'Note, Mint: Two')).toHaveCount(1);
    await phone.close();
  });

  test('ZFL-12 AK2: with characters that need Alt or AltGr on German keyboards should write them', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Characters');
    const page = await openBoardPage(mira, board);
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.type('a [ ] { } | @ \\ ~ €');
    await page.keyboard.press('Escape');

    await expect.poll(() => savedText(page, board)).toBe('a [ ] { } | @ \\ ~ €');
  });

  test('SPR-03 AK2: with people who read different languages should break the same lines for both', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Lines', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Straßenbahnhaltestellenverzeichnis for everybody');
    const other = await openBoardPage(aylin, board);
    await speak(other, 'de');
    const linesOn = async (of: Page) => {
      await clickObject(of, /Straßenbahn/);
      const lines = of.locator('.writing-field .line-end');
      await expect(lines.first()).toBeVisible();
      return lines.allTextContents();
    };

    const [english, german] = [await linesOn(page), await linesOn(other)];

    expect(english.length).toBeGreaterThan(1);
    expect(german).toEqual(english);
  });

  test('ZFL-13 AK4: with the page reloaded in the same tab should still take back the last step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Reload'));
    await writeNotes(page, 'One', 'Two');
    // The last note is still selected.
    await page.keyboard.press('Delete');
    await expect(objectOn(page, 'Note, Straw: Two')).toHaveCount(0);
    await expect(statusLine(page, 'Saved')).toBeVisible();

    await page.reload();
    await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();

    await expect(objectOn(page, 'Note, Straw: Two')).toBeVisible();
  });

  test('NOT-05 AK3: with ten notes written by keyboard should keep all of them in view', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Ten notes'));
    const words = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'] as const;

    await writeNotes(page, 'Zero', ...words);

    await expect(objectOn(page, /^Note, Straw: \w+\. Author: Mira/)).toHaveCount(10);
    await expect(objectOn(page, 'Note, Straw: Zero')).toBeInViewport({ ratio: 1 });
    await expect(objectOn(page, 'Note, Straw: Nine')).toBeInViewport({ ratio: 1 });
  });

  test('BAR-04 AK1: with five notes written and one recoloured should need no pointer', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Task two'));
    await writeNotes(page, 'One', 'Two', 'Three', 'Four', 'Five');

    await page.keyboard.press('F6');
    await expect(page.getByRole('button', { name: 'Straw' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');

    await expect(objectOn(page, 'Note, Mint: Five')).toBeVisible();
    await expect(objectOn(page, /^Note, Straw/)).toHaveCount(4);
  });

  test('OBJ-01: with the note just left clicked again should go on writing in it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Again'));
    await writeNotes(page, 'One');
    await clickObject(page, 'Note, Straw: One');
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.type('ness');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: Oneness')).toBeVisible();
  });

  test('NOT-05 AK1, BAR-05 AK1: with Ctrl and Enter should lead on below and say so', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Below'));
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('One');

    await page.keyboard.press('Control+Enter');
    await expect(page.locator('p[aria-live="polite"]')).toContainText('Note added, next to “One”.');
    await page.keyboard.type('Two');
    await page.keyboard.press('Escape');

    const one = await centerOf(objectOn(page, 'Note, Straw: One'));
    await expectAt(objectOn(page, 'Note, Straw: Two'), one.x, one.y + 220);
  });

  test('BRD-03 AK2: with a board emptied again should not invite on the next visit', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Emptied'));
    await writeNotes(page, 'One');
    await page.keyboard.press('Delete');
    await expect(objectOn(page, /./)).toHaveCount(0);
    await expect(statusLine(page, 'Saved')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
    await page.getByRole('button', { name: 'Zoom in' }).click();

    await expect(page.getByRole('button', { name: /^Zoom 135%/ })).toBeVisible();
    await expect(objectOn(page, /./)).toHaveCount(0);
    await expect(writingField(page)).toHaveCount(0);
  });

  test('NOT-04 AK4: with the language of the board changed should break lines by its rules at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Rules'));
    await writeNotes(page, 'Straßenbahnhaltestellenverzeichnis');
    const lines = page.locator('.writing-field .line-end');
    await clickObject(page, /Straßenbahn/);
    await expect(writingField(page)).toBeFocused();
    const before = await lines.allTextContents();
    await page.keyboard.press('Escape');

    const settings = await openBoardSettings(page);
    await selectOption(page, 'Language of the board', 'Deutsch');
    await page.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);
    await clickObject(page, /Straßenbahn/);
    await expect(writingField(page)).toBeFocused();

    await expect.poll(() => lines.allTextContents()).not.toEqual(before);
  });
}

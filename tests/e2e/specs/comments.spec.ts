import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  holdChanges,
  networkOf,
  objectOn,
  openBoardPage,
  showBoard,
  untilCaughtUp,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import {
  commentTool,
  card,
  pins,
  list,
  listButton,
  commentOnNote,
  putComment,
  words,
} from '../support/comments.ts';

if (needsServer) {
  test('ZUS-07 AK1: with the tool, the note and "Send" clicked should comment on the note', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));

    await commentOnNote(page, 'Who has the key?');

    await expect(pins(page)).toHaveAccessibleName('1 comment, started by Mira Sandhoff');
  });

  test('ZUS-07 AK1: with the note not saved yet should send the comment once it is', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const changes = await holdChanges(page);
    await showBoard(page, await createBoard(mira, baseURL, 'Tool wall'));
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/comments')) sent.push('comment');
    });
    await writeNotes(page, 'Repair corner');
    await page.keyboard.press('c');
    await page.keyboard.type('Who has the key?');

    await card(page).getByRole('button', { name: 'Send' }).click();

    await expect(page.getByText(/^This will go ahead as soon as/)).toBeVisible();
    await expect(card(page).getByRole('textbox')).toHaveValue('Who has the key?');
    expect(sent).toEqual([]);
    await expectAccessible(page, true);
    changes.letGo();
    await expect(card(page).getByRole('log')).toContainText('Who has the key?');
    expect(sent).toEqual(['comment']);
  });

  test('ZUS-07 AK1, ZUS-04 AK3: with the connection lost and the card closed should send the comment after the note', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const network = await networkOf(page);
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await Promise.all([untilCaughtUp(page), showBoard(page, board)]);
    network.cut();
    await writeNotes(page, 'Repair corner');
    await page.keyboard.press('c');
    await page.keyboard.type('Who has the key?');
    await card(page).getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText(/^This will go ahead as soon as/)).toBeVisible();
    await card(page).getByRole('button', { name: 'Close' }).click();

    network.restore();

    await expect(pins(page)).toHaveAccessibleName('1 comment, started by Mira Sandhoff');
    await pins(page).click();
    await expect(card(page).getByRole('log')).toContainText('Who has the key?');
    await expect(card(page).getByRole('textbox', { name: 'Write a reply' })).toHaveValue('');
  });

  test('ZUS-07 AK1: with the keyboard only should write at the selected note', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await writeNotes(page, 'Repair corner');
    await page.keyboard.press('c');
    await page.keyboard.type('Who has the key?');

    await page.keyboard.press('ControlOrMeta+Enter');

    await expect(card(page).getByRole('log')).toContainText('Who has the key?');
    await expect(pins(page)).toHaveCount(1);
  });

  test('ZUS-07 AK1: with the board just opened should not move any tool or button afterwards', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const page = await mira.newPage();
    await page.addInitScript(() => {
      const places: Record<string, number[]> = {};
      Object.assign(globalThis, { places });
      const look = (): void => {
        for (const area of ['toolbar', 'header']) {
          const buttons = document.querySelectorAll(`[data-area="${area}"] button`);
          for (const button of buttons) {
            const name = button.getAttribute('aria-label') ?? button.textContent.trim();
            const { x, width } = button.getBoundingClientRect();
            // The title follows the length of the name, everything else stands to the right.
            if (width === 0 || name === 'Tool wall') continue;
            const known = places[`${area} ${name}`] ?? [];
            places[`${area} ${name}`] = known;
            if (!known.includes(Math.round(x))) known.push(Math.round(x));
          }
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await showBoard(page, board);

    await expect(listButton(page)).toBeVisible();
    await page.waitForLoadState('networkidle');

    const places = await page.evaluate(() => globalThis.places);
    expect(Object.keys(places)).toContain('toolbar Comment');
    // A pixel comes from the typeface, which arrives after the first picture.
    const moved = Object.entries(places).filter(
      ([, known]) => Math.max(...known) - Math.min(...known) > 2,
    );
    expect(moved).toEqual([]);
  });

  test('ZUS-07 AK2: with the note moved should take its pin along', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await commentOnNote(page, 'Too far left');
    await page.keyboard.press('Escape');
    const before = await centerOf(pins(page));
    const { x, y } = await centerOf(objectOn(page, /Repair corner/));

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 40, { steps: 4 });
    await page.mouse.up();

    await expect
      .poll(async () => {
        const after = await centerOf(pins(page));
        return Math.hypot(after.x - before.x - 60, after.y - before.y - 40);
      })
      .toBeLessThan(20);
  });

  test('ZUS-07 AK3: with an answer should show it to the others at once', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const [first, second] = [await openBoardPage(mira, board), await openBoardPage(aylin, board)];
    await pins(first).click();
    await pins(second).click();

    await card(second).getByRole('textbox', { name: 'Write a reply' }).fill('Yes, at ten');
    await card(second).getByRole('button', { name: 'Send' }).click();

    await expect(card(first).getByRole('log')).toContainText('Yes, at ten');
  });

  test('ZUS-07 AK3: with a comment deleted should bring it back with "Undo"', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    await pins(page).click();
    await card(page)
      .getByRole('button', { name: /^Options for the comment/ })
      .click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(pins(page)).toHaveCount(0);

    await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();

    await expect(pins(page)).toHaveCount(1);
  });

  test('ZUS-07 AK3: with a comment edited should show the new words', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    await pins(page).click();
    await card(page)
      .getByRole('button', { name: /^Options for the comment/ })
      .click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();

    await card(page).getByRole('textbox', { name: 'Edit' }).fill('Is Sunday fine?');
    await card(page).getByRole('button', { name: 'Save' }).click();

    await expect(card(page).getByRole('log')).toContainText('Is Sunday fine?');
    await expect(card(page).getByRole('log')).toContainText('(edited)');
  });

  for (const { ending, end } of [
    { ending: 'given up with Escape', end: (page: Page) => page.keyboard.press('Escape') },
    {
      ending: 'saved',
      end: (page: Page) => card(page).getByRole('button', { name: 'Save' }).click(),
    },
  ]) {
    test(`ZUS-07 AK3: with the change of a comment ${ending} should keep "Delete" from the selected note`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
      await writeNotes(page, 'Repair corner');
      await page.keyboard.press('c');
      await page.keyboard.type('Who has the key?');
      await card(page).getByRole('button', { name: 'Send' }).click();
      const options = card(page).getByRole('button', { name: /^Options for the comment/ });
      await options.click();
      await page.getByRole('menuitem', { name: 'Edit' }).click();
      await expect(card(page).getByRole('textbox', { name: 'Edit' })).toBeFocused();

      await end(page);
      await expect(options).toBeFocused();
      await page.keyboard.press('Delete');

      await expect(card(page)).toBeVisible();
      await expect(objectOn(page, /Repair corner/)).toHaveCount(1);
    });
  }

  test('ZUS-07 AK3: with a link to a comment should open the board at the thread', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const thread = await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);

    const page = await openBoardPage(mira, `${board}#comment=${thread}`);

    await expect(card(page).getByRole('log')).toContainText('Is Saturday fine?');
  });

  test('ZUS-07 AK4: with a thread resolved should move it to "Resolved"', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    await listButton(page).click();
    await list(page)
      .getByRole('button', { name: /Is Saturday fine/ })
      .click();

    await card(page).getByRole('button', { name: 'Mark as resolved' }).click();

    await expect(list(page).getByText(/^No open comments/)).toBeVisible();
    await expect(pins(page)).toHaveCount(0);
    await list(page).getByRole('button', { name: 'Resolved' }).click();
    await expect(list(page).getByRole('button', { name: /Is Saturday fine/ })).toBeVisible();
  });

  test('ZUS-07 AK4: with a thread resolved while the server takes long should be out of the way at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(mira, board);
    const { promise: isWanted, resolve: letFail } = Promise.withResolvers<undefined>();
    await page.route('**/comments/*/resolved', async (route) => {
      await isWanted;
      await route.abort();
    });
    await pins(page).click();

    await card(page).getByRole('button', { name: 'Mark as resolved' }).click();

    await expect(card(page)).toHaveCount(0);
    await expect(pins(page)).toHaveCount(0);
    letFail(undefined);
    await expect(page.getByText('No connection to the server.')).toBeVisible();
    await expect(card(page).getByRole('log')).toContainText('Is Saturday fine?');
  });

  test('ZUS-07 AK6: with something new should mark it until the person has opened it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    await putComment(mira, baseURL, board, [words('Is Saturday fine?')]);
    const page = await openBoardPage(aylin, board);
    await expect(listButton(page)).toContainText('1 unread');

    await page.getByRole('button', { name: /^New: 1 comment/ }).click();

    await expect(listButton(page)).not.toContainText('unread');
    await page.reload();
    await expect(pins(page)).toHaveAccessibleName('1 comment, started by Mira Sandhoff');
  });

  test('ZUS-08 AK1: with "@" and a name should mention the person', async ({ signIn, baseURL }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    const page = await openBoardPage(mira, board);
    await commentOnNote(page, 'Look here');

    await card(page).getByRole('textbox', { name: 'Write a reply' }).fill('Can you help, @ayl');
    await page.getByRole('option', { name: /Aylin Torun/ }).click();
    await page.keyboard.type('please?');
    await page.keyboard.press('ControlOrMeta+Enter');

    await expect(card(page).getByRole('log')).toContainText('Can you help, @Aylin Torun please?');
  });

  for (const [place, keys, written] of [
    ['at the name', [], 'Please, @Aylin Torun '],
    ['taken out of it', Array.from('@ayl', () => 'ArrowLeft'), 'Please, @ayl'],
    ['marking a letter of it', ['Shift+ArrowLeft'], 'Please, @ayl'],
  ] as const) {
    test(`ZUS-08 AK1: with Tab and the caret ${place} should only mention who is asked for there`, async ({
      signIn,
      baseURL,
    }) => {
      const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
      const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
      const page = await openBoardPage(mira, board);
      await commentOnNote(page, 'Look here');
      const field = card(page).getByRole('textbox', { name: 'Write a reply' });
      await field.fill('Please, @ayl');
      await expect(page.getByRole('option', { name: /Aylin Torun/ })).toBeVisible();
      for (const key of keys) await page.keyboard.press(key);

      await page.keyboard.press('Tab');

      await expect(page.getByRole('option')).toHaveCount(0);
      await expect(field).toHaveValue(written);
    });
  }

  test('ZUS-08 AK1: with somebody without access should offer to give it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await commentOnNote(page, 'Look here');
    await card(page).getByRole('textbox', { name: 'Write a reply' }).fill('@jon');
    await page.getByRole('option', { name: /Jonas Perlich.*No access/ }).click();

    await card(page).getByRole('button', { name: 'Give access' }).click();

    await expect(card(page).getByRole('textbox', { name: 'Write a reply' })).toHaveValue(
      '@Jonas Perlich ',
    );
  });

  test('ZUS-08 AK1: with Escape in the question about access should go on with the changed comment', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await commentOnNote(page, 'Look here');
    await card(page)
      .getByRole('button', { name: /^Options for the comment/ })
      .click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    const field = card(page).getByRole('textbox', { name: 'Edit' });
    await field.fill('Look over there @jon');
    await page.getByRole('option', { name: /Jonas Perlich.*No access/ }).click();
    await card(page).getByRole('button', { name: 'Give access' }).focus();

    await page.keyboard.press('Escape');

    await expect(card(page).getByRole('button', { name: 'Give access' })).toHaveCount(0);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Look over there @jon');
    await page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
  });

  test('ZUG-10 AK4: with the right to comment only should comment without the other tools', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = [await signIn('mira'), await signIn('emil')];
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'comment' });
    const page = await openBoardPage(emil, board);
    const tools = page.getByRole('toolbar', { name: 'Tools' });
    await expect(tools.getByRole('button', { name: 'Note' })).toHaveCount(0);

    await commentTool(page).click();
    await page.mouse.click(400, 300);
    await page.keyboard.type('From the side');
    await page.keyboard.press('ControlOrMeta+Enter');

    await expect(pins(page)).toHaveCount(1);
  });
}

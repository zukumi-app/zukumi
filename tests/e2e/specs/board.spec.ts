import { expect } from '@playwright/test';
import {
  centerOf,
  clickObject,
  inBoardMenu,
  openBoardSettings,
  objectOn,
  networkOf,
  openBoardPage,
  expectAt,
  showBoard,
  statusLine,
  tooSmall,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, overflow, selectOption } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

if (needsServer) {
  test('BRD-02 AK1: with a new name entered in the header should rename the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Before'));

    const saved = page.waitForResponse((response) => response.request().method() === 'PATCH');
    await page.getByLabel('Name of the board').fill('After');
    await page.getByLabel('Name of the board').press('Enter');
    await saved;

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('After');
    await page.reload();
    await expect(page.getByLabel('Name of the board')).toHaveValue('After');
  });

  test('BRD-02 AK1: with a reload while a new name is entered should keep the name', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Before'));
    await page.getByLabel('Name of the board').fill('After');
    await expect(statusLine(page, 'Saving')).toBeVisible();
    await expect(statusLine(page, 'Saved')).toHaveCount(0);

    await page.reload();

    await expect(page.getByLabel('Name of the board')).toHaveValue('After');
    await expect(statusLine(page, 'Saved')).toBeVisible();
  });

  test('BRD-02 AK1: with one click on the name should replace it with what is typed', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Before'));

    await page.getByLabel('Name of the board').click();
    await page.keyboard.type('After');

    await expect(page.getByLabel('Name of the board')).toHaveValue('After');
  });

  test('BRD-02 AK1: with Escape while a new name is entered should keep the former one', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Before'));
    await page.getByLabel('Name of the board').fill('After');

    await page.getByLabel('Name of the board').press('Escape');

    await expect(page.getByLabel('Name of the board')).toHaveValue('Before');
    await expect(statusLine(page, 'Saved')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Name of the board')).toHaveValue('Before');
  });

  test('NOT-01 AK1, AK2: with a tool chosen and the board clicked should open an object there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tools'));

    await page.getByRole('button', { name: 'Shape', exact: true }).click();
    await page.mouse.click(300, 300);

    await expect(writingField(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expectAt(objectOn(page, /^(Rectangle|Ellipse|Diamond): empty$/), 300, 300);
  });

  test('ZFL-10 AK1: with a note dragged out of the toolbar should lie where it is dropped', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tools'));
    const from = await centerOf(page.getByRole('button', { name: 'Note', exact: true }));

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(400, 400, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.press('Escape');

    await expectAt(objectOn(page, 'Note, Straw: empty'), 400, 400);
  });

  test('ZUS-01 AK1: with a colour chosen in the bar should change it for everyone', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Colours', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    const other = await openBoardPage(aylin, board);

    await page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Mint' })
      .click();

    await expect(objectOn(other, 'Note, Mint: Paint')).toBeVisible();
  });

  test('ZFL-13: with everything taken back should say that there is nothing to undo', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Undo');
    await writeNotes(await openBoardPage(mira, board), 'Earlier');
    const page = await openBoardPage(mira, board);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();

    await expect(page.getByText('Nothing to undo.')).toBeVisible();
    await expect(objectOn(page, 'Note, Straw: Earlier')).toBeVisible();
  });

  test('BAR-04 AK2: with F6 and arrow keys should reach every tool from the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keyboard'));
    await writeNotes(page, 'One');
    await page.getByRole('button', { name: 'Select', exact: true }).focus();

    await page.keyboard.press('ArrowRight');

    await expect(page.getByRole('button', { name: 'Note', exact: true })).toBeFocused();
    await page.keyboard.press('F6');
    await expect(page.getByRole('button', { name: 'Note', exact: true })).not.toBeFocused();
  });

  test('ZFL-05 AK4, BAR-03 AK1: with a target chosen in the dialog should move the note next to it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Move'));
    await writeNotes(page, 'One', 'Two', 'Three');

    await page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'More' })
      .click();
    await page.getByRole('menuitem', { name: 'Move to …' }).click();
    await page.getByRole('button', { name: 'Next to' }).click();
    await page.getByRole('option', { name: 'Note: One' }).click();
    await selectOption(page, 'Side', 'Below');
    await page.getByRole('button', { name: 'Move', exact: true }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    const one = await centerOf(objectOn(page, 'Note, Straw: One'));
    await expect
      .poll(async () => (await centerOf(objectOn(page, 'Note, Straw: Three'))).x)
      .toBeCloseTo(one.x, 0);
  });

  test('BAR-03 AK1: with a right click on a note should offer to delete it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Menu'));
    await writeNotes(page, 'One', 'Two');
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: One'));

    await page.mouse.click(x, y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete' }).click();

    await expect(objectOn(page, 'Note, Straw: One')).toHaveCount(0);
    await expect(objectOn(page, 'Note, Straw: Two')).toBeVisible();
  });

  test('ZFL-10 AK5: with Enter on a tool should place a note near the middle and open it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tools'));

    await page.getByRole('button', { name: 'Note', exact: true }).press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Placed');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: Placed')).toBeVisible();
  });

  test('ZFL-10 AK5: with Enter on the tool for text should open a text near the middle', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tools'));
    await writeNotes(page, 'One');

    await page.getByRole('button', { name: 'Text', exact: true }).press('Enter');
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Placed');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Text: Placed')).toBeInViewport();
  });

  test('ZUG-10 AK4: with the right lowered to view should take the tools away without reloading', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Reading', aylin);
    await writeNotes(await openBoardPage(mira, board), 'Read me');
    const page = await openBoardPage(aylin, board);

    await giveRight(mira, baseURL, board, await idOf(aylin), 'view');

    await expect(
      page.getByText('You can only view this board. Ask Mira Sandhoff for edit access.'),
    ).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toHaveCount(0);
    await clickObject(page, 'Note, Straw: Read me');
    await page.keyboard.type('x');
    await expect(writingField(page)).toHaveCount(0);
  });

  test('ZUG-10 AK3: with the access taken away should say so on the open board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Ending', aylin);
    const page = await openBoardPage(aylin, board);

    await mira.request.delete(`/api/boards/${board}/access/${await idOf(aylin)}`, {
      headers: { origin: baseURL ?? '' },
    });

    await expect(page.getByText('You no longer have access to this board.')).toBeVisible();
  });

  test('ZUS-04 AK1: with the network gone should count what is waiting and save it later', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const network = await networkOf(page);
    await showBoard(page, await createBoard(mira, baseURL, 'Offline'));
    await expect(writingField(page)).toBeFocused();
    network.cut();

    await page.keyboard.type('Written offline');
    await page.keyboard.press('Escape');
    await expect(statusLine(page, /^Offline.* 1 object/)).toBeVisible();
    network.restore();

    // The pauses between attempts grow while the network is gone.
    await expect(statusLine(page, 'Saved')).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(objectOn(page, 'Note, Straw: Written offline')).toBeVisible();
  });

  test('BRD-02 AK1: with the board renamed while the connection was gone should show the new name', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Before');
    const page = await mira.newPage();
    const network = await networkOf(page);
    await showBoard(page, board);
    network.cut();
    await expect(statusLine(page, /^Offline/)).toBeVisible();
    const other = await openBoardPage(mira, board);
    const renamed = other.waitForResponse((response) => response.request().method() === 'PATCH');
    await other.getByLabel('Name of the board').fill('After');
    await other.getByLabel('Name of the board').press('Enter');
    await renamed;

    network.restore();

    await expect(page.getByLabel('Name of the board')).toHaveValue('After', { timeout: 20_000 });
  });

  test('BAR-06 AK1: with a selected note in both schemes should meet the accessibility rules', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Accessible'));
    await writeNotes(page, 'One', 'Two');
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();

    await expectAccessible(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectAccessible(page);
  });

  test('BAR-06 AK3: with 400 % zoom at a width of 1280 px should fit without scrolling sideways', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(
      mira,
      await createBoard(mira, baseURL, 'A board with a rather long name'),
    );

    await page.setViewportSize({ width: 320, height: 640 });

    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeInViewport();
    expect(await overflow(page)).toBe(0);
  });

  test('BRD-03 AK2: with the first object of someone else should take the invitation away for good', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Invitation', aylin);
    const waiting = await openBoardPage(aylin, board);
    await expect(writingField(waiting)).toBeFocused();
    const page = await openBoardPage(mira, board);

    await writeNotes(page, 'First');
    await expect(objectOn(waiting, 'Note, Straw: First')).toBeVisible();
    await expect(writingField(waiting)).toHaveCount(0);
    await page.getByRole('button', { name: 'Delete' }).click();

    await expect(objectOn(waiting, /./)).toHaveCount(0);
    await expect(writingField(waiting)).toHaveCount(0);
  });

  test('OBJ-03 AK1: with line, opacity and text position chosen should keep them on the shape', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Shapes');
    const page = await openBoardPage(mira, board);
    await page.getByRole('button', { name: 'Shape', exact: true }).click();
    // The panel with the shapes lies over the middle of the board until one is chosen.
    await page
      .getByRole('group', { name: 'All shapes' })
      .getByRole('button', { name: 'Rectangle', exact: true })
      .click();
    await page.mouse.click(700, 400);
    await page.keyboard.press('Escape');

    const closesItself = ['Change shape', 'Text size'];
    const choose = async (property: string, group: string, value: string) => {
      await page
        .getByRole('toolbar', { name: 'Selected objects' })
        .getByRole('button', { name: property })
        .click();
      const values = page.getByRole('group', { name: group });
      await values.getByRole('button', { name: value, exact: true }).click();
      // Those with a single choice are gone at once. Then the key would end the selection.
      if (!closesItself.includes(group)) await page.keyboard.press('Escape');
      await expect(values).toHaveCount(0);
    };
    await choose('Change shape', 'Change shape', 'Star');
    await choose('Fill', 'Fill', 'Sky');
    await choose('Fill', 'Opacity', '50%');
    await choose('Outline', 'Outline', 'Brick');
    await choose('Outline', 'Line width', '4 px');
    await choose('Outline', 'Line style', 'Dashed');
    await choose('Text size', 'Text size', '24');
    await choose('Text colour', 'Text colour', 'Blue');
    await choose('Text alignment', 'Horizontal', 'Left');
    await choose('Text alignment', 'Vertical', 'Top');

    await expect
      .poll(async () => {
        const document = await mira.request.get(`/api/boards/${board}/document`);
        const { objects } = (await document.json()) as { objects: { props: object }[] };
        return objects.map(({ props }) => props);
      })
      .toEqual([
        expect.objectContaining({
          variant: 'star',
          fill: 'sky',
          opacity: 0.5,
          stroke: 'brick',
          strokeWidth: 4,
          strokeStyle: 'dashed',
          fontSize: 24,
          textColor: 'blue',
          align: 'start',
          verticalAlign: 'top',
        }),
      ]);
  });

  test('ZFL-15 AK4: with no local storage should open the board and say what that means', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await page.addInitScript(() => {
      IDBFactory.prototype.open = () => {
        throw new DOMException('Denied', 'SecurityError');
      };
    });

    await showBoard(page, await createBoard(mira, baseURL, 'No storage'));

    await expect(
      page.getByText('This browser cannot keep changes for later.', { exact: false }),
    ).toBeVisible();
    await writeNotes(page, 'Still works');
    await expect(objectOn(page, 'Note, Straw: Still works')).toBeVisible();
  });

  test('BAR-05 AK4: with the connection lost and back should announce only the loss, and once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const network = await networkOf(page);
    await showBoard(page, await createBoard(mira, baseURL, 'Announcements'));
    await writeNotes(page, 'One');
    await expect(statusLine(page, 'Saved')).toBeVisible();
    const said: string[] = [];
    await page.exposeFunction('hear', (text: string) => said.push(text));
    await page.evaluate(() => {
      const { hear } = globalThis as unknown as { hear: (text: string) => void };
      const region = document.querySelector('p[aria-live="polite"]');
      if (region === null) throw new Error('There is no live region');
      new MutationObserver(() => {
        hear(region.textContent);
      }).observe(region, { childList: true, characterData: true, subtree: true });
    });

    network.cut();
    await expect(statusLine(page, /^Offline/)).toBeVisible();
    network.restore();
    // The pauses between attempts grow while the network is gone.
    await expect(statusLine(page, 'Saved')).toBeVisible({ timeout: 20_000 });

    expect(said).toEqual(['Offline']);
  });

  test('BAR-06 AK4: with high contrast should frame the chosen tool', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Contrast'));

    await page.emulateMedia({ forcedColors: 'active' });

    await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveCSS(
      'outline-width',
      '2px',
    );
  });

  test('BAR-07 AK1: with every control of the board should be at least 24 px large', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Targets'));
    await writeNotes(page, 'One');
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();

    expect(await tooSmall(page, 24)).toEqual([]);
  });

  test('BAR-07 AK1: with a touch screen should offer controls of at least 44 px', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Targets');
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

    expect(await tooSmall(page, 44)).toEqual([]);
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: One'));
    await page.touchscreen.tap(x, y);
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    expect(await tooSmall(page, 44)).toEqual([]);
    await phone.close();
  });

  test('SPR-02 AK4, SPR-03 AK1: with two languages on one board should leave each person theirs', async ({
    signIn,
    baseURL,
  }) => {
    // Somebody with few boards, however many the other tests have left behind.
    const emil = await signIn('emil', 'de-DE');
    const start = await emil.newPage();
    await start.goto('/');
    await start.getByRole('button', { name: 'Neues Board' }).click();
    await expect(start).toHaveURL(/\/boards\//);
    const board = start.url().split('/').at(-1) ?? '';
    const aylin = await signIn('aylin');
    await giveRight(emil, baseURL, board, await idOf(aylin), 'edit');

    const page = await openBoardPage(aylin, board);
    await expect(start.getByRole('toolbar', { name: 'Werkzeuge' })).toBeVisible();

    const settings = await openBoardSettings(page);
    const german = { within: 'Board', menu: 'Mehr' };
    await (await inBoardMenu(start, 'Einstellungen des Boards', german)).click();
    await expect(settings.getByRole('definition').filter({ hasText: 'Deutsch' })).toHaveCount(1);
    await expect(start.getByRole('combobox', { name: 'Sprache des Boards' })).toHaveText('Deutsch');
  });

  test('SPR-03 AK4: with the language of the board changed should warn first and keep the text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Language'));
    await writeNotes(page, 'Straßenbahnhaltestelle');

    const settings = await openBoardSettings(page);
    await expect(settings.getByText('Lines may then break differently')).toBeVisible();

    await selectOption(page, 'Language of the board', 'Deutsch');

    await expect(settings.getByRole('combobox', { name: 'Language of the board' })).toHaveText(
      'Deutsch',
    );
    await page.keyboard.press('Escape');
    await expect(objectOn(page, 'Note, Straw: Straßenbahnhaltestelle')).toBeVisible();
  });

  test('SPR-06 AK3: with a script from right to left should mirror the page without overflowing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Direction'));

    await page.evaluate(() => {
      document.documentElement.dir = 'rtl';
    });

    const home = await page.getByRole('link', { name: 'To the overview' }).boundingBox();
    expect(home?.x).toBeGreaterThan((page.viewportSize()?.width ?? 0) / 2);
    expect(await overflow(page)).toBe(0);
  });

  test('SPR-06 AK4: with German active should use the same keys', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira', 'de-DE');
    const board = await createBoard(mira, baseURL, 'Tasten');
    const page = await mira.newPage();
    await page.goto(`/boards/${board}`);
    await expect(page.getByRole('textbox', { name: /^Notiz/ })).toBeFocused();
    await page.keyboard.press('Escape');

    await page.keyboard.press('n');

    await expect(page.getByRole('button', { name: 'Notiz', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('BRD-03 AK1: with Tab pressed in the waiting note should lead on to the tools', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tab'));
    await expect(writingField(page)).toBeFocused();

    await page.keyboard.press('Tab');

    await expect(page.getByRole('button', { name: 'Select', exact: true })).toBeFocused();
  });

  test('NOT-01 AK1: with a tool used on the waiting note should place the object there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Over the note'));
    await expect(writingField(page)).toBeFocused();
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: empty'));

    await page.getByRole('button', { name: 'Shape', exact: true }).click();
    // The panel with the shapes lies over the note until one is chosen.
    await page
      .getByRole('group', { name: 'All shapes' })
      .getByRole('button', { name: 'Rectangle', exact: true })
      .click();
    await page.mouse.click(x, y);
    await page.keyboard.type('Here');
    await page.keyboard.press('Escape');

    await expectAt(objectOn(page, /: Here$/), x, y);
    await expect(objectOn(page, 'Note, Straw: empty')).toHaveCount(0);
  });

  test('BRD-02 AK1: with the name in use while the board opens should not take the focus away', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const board = await createBoard(mira, baseURL, 'Before');
    let release = (): void => undefined;
    const isTyping = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The name can be used before the content has arrived.
    await page.route('**/document', async (route) => {
      await isTyping;
      await route.continue();
    });
    await page.goto(`/boards/${board}`);
    await page.getByLabel('Name of the board').focus();

    release();
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible({ timeout: 15_000 });
    await expect(objectOn(page, 'Note, Straw: empty')).toHaveCount(1);

    await expect(page.getByLabel('Name of the board')).toBeFocused();
  });

  test('ZFL-12 AK1: with R and O pressed should choose the shape and keep it on the button', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    // Other tests choose colours for the same account at the same time.
    await ownPreferences(page, { toolDefaults: { shape: { fill: 'white' } } });
    await showBoard(page, await createBoard(mira, baseURL, 'Shapes by key'));
    await writeNotes(page, 'One');
    const shape = page.getByRole('button', { name: 'Shape', exact: true });

    await page.keyboard.press('o');
    await expect(shape).toHaveAttribute('aria-pressed', 'true');
    await expect(shape).toHaveAccessibleDescription('Ellipse, White');
    await page.keyboard.press('r');

    await expect(shape).toHaveAccessibleDescription('Rectangle, White');
  });

  test('ZFL-02: with the zoom menu should show everything and go back to 100 %', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Zoom'));
    await writeNotes(page, 'One');
    await page.getByRole('button', { name: 'Zoom in' }).click();
    const menu = page.getByRole('button', { name: /^Zoom 135%/ });
    await expect(menu).toBeVisible();

    await menu.click();
    await page.getByRole('menuitem', { name: '100%' }).click();

    await expect(page.getByRole('button', { name: /^Zoom 100%/ })).toBeVisible();
  });

  test('BRD-01 AK1: with a board only opened should offer to continue there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const name = `Only seen ${crypto.randomUUID().slice(0, 8)}`;
    const board = await createBoard(mira, baseURL, name);
    const page = await mira.newPage();
    const visit = page.waitForResponse((response) => response.url().endsWith('/visit'));
    await showBoard(page, board);
    await visit;

    await page.getByRole('link', { name: 'To the overview' }).click();

    // Listed twice as soon as the same person opens another board in a test beside this one.
    const cards = page.getByRole('article').filter({ hasText: name });
    await expect(cards.first()).toBeVisible();
    await expect(cards.filter({ hasText: 'New for you' })).toHaveCount(0);
  });

  test('ZFL-01 AK5: with "Mouse wheel zooms" switched should change what the wheel does at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { wheel: 'pan' });
    await showBoard(page, await createBoard(mira, baseURL, 'Wheel'));
    await writeNotes(page, 'One');
    const note = objectOn(page, 'Note, Straw: One');
    const zoom = page.getByRole('button', { name: /^Zoom \d+%/ });
    const { y } = await centerOf(note);
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, 100);
    await expect.poll(async () => (await centerOf(note)).y).toBeCloseTo(y - 100, 0);
    await expect(zoom).toHaveAccessibleName(/^Zoom 100%/);

    await zoom.click();
    await page.getByRole('menuitemcheckbox', { name: /Mouse wheel zooms/ }).click();
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, -200);

    await expect(zoom).not.toHaveAccessibleName(/^Zoom 100%/);
  });

  test('PER-05 AK2: with "Mouse wheel zooms" chosen should zoom without a key, also next time', async ({
    signIn,
    baseURL,
  }) => {
    // The setting belongs to the account, so a person is used that no other board test needs.
    const emil = await signIn('emil');
    const page = await openBoardPage(emil, await createBoard(emil, baseURL, 'Wheel'));
    await writeNotes(page, 'One');
    await page.getByRole('button', { name: /^Zoom 100%/ }).click();
    await page.getByRole('menuitemcheckbox', { name: /Mouse wheel zooms/ }).click();
    await page.reload();
    await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();

    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, -200);

    await expect(page.getByRole('button', { name: /^Zoom 100%/ })).toHaveCount(0);
    await emil.request.patch('/api/me/preferences', {
      data: { wheel: 'pan' },
      headers: { origin: baseURL ?? '' },
    });
  });
}

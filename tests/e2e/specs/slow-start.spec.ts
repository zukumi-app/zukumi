import { expect, type Locator, type Page } from '@playwright/test';
import {
  centerOf,
  leaveFirstNote,
  objectOn,
  openBoardPage,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

if (needsServer) {
  test('BRD-03 AK1: with a menu opened while the board loads should leave the menu open', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const page = await mira.newPage();
    const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
    await page.route('**/document', async (route) => {
      await isWanted;
      await route.continue();
    });
    await page.goto(`/boards/${board}`);
    await page.getByRole('button', { name: 'Mira Sandhoff, settings' }).click();
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
    await expect(signOut).toBeVisible();

    letItCome(undefined);

    // The note lies ready, but the caret stays out of it.
    await expect(page.getByRole('banner').getByText('Saved', { exact: true })).toBeVisible();
    await expect(page.locator('[data-area=canvas]')).toBeAttached();
    await expect(writingField(page)).toHaveCount(0);
    await expect(signOut).toBeVisible();
  });

  for (const { name, shown } of [
    { name: 'Search this board', shown: 'search' },
    { name: 'List', shown: 'complementary' },
  ] as const) {
    test(`SVE-01, BAR-02: with "${name}" clicked while the board loads should open it afterwards`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Early search');
      await writeNotes(await openBoardPage(mira, board), 'Ladder');
      const page = await mira.newPage();
      const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
      await page.route('**/document', async (route) => {
        await isWanted;
        await route.continue();
      });
      await page.goto(`/boards/${board}`);
      await page.getByRole('banner').getByRole('button', { name, exact: true }).click();

      letItCome(undefined);

      await expect(page.getByRole(shown, { name, exact: true })).toBeVisible();
    });
  }

  test('ZUS-05, Q-08: with notes made while code is still loading should lose none of them', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Slow line');
    await writeNotes(await openBoardPage(mira, board), 'Before');
    const page = await mira.newPage();
    const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
    let hasDocument = false;
    await page.route('**/document', async (route) => {
      hasDocument = true;
      await route.continue();
    });
    await page.route('**/_nuxt/*.js', async (route) => {
      if (hasDocument) await isWanted;
      await route.continue();
    });
    await page.goto(`/boards/${board}`);
    await expect(objectOn(page, /Before/)).toHaveCount(1);
    for (const x of [300, 950]) {
      await page.getByRole('button', { name: 'Note', exact: true }).click();
      await page.mouse.click(x, 250);
    }
    await expect(objectOn(page, /^Note/)).toHaveCount(3);

    letItCome(undefined);

    await expect(page.getByRole('banner').getByText('Saved', { exact: true })).toBeVisible();
    const again = await openBoardPage(mira, board);
    await expect(objectOn(again, /^Note/)).toHaveCount(3);
  });

  for (const { way, press, release } of [
    {
      way: 'the pointer',
      press: async (page: Page, button: Locator) => {
        const { x, y } = await centerOf(button);
        await page.mouse.move(x, y);
        await page.mouse.down();
      },
      release: (page: Page) => page.mouse.up(),
    },
    {
      way: 'the space bar',
      press: async (page: Page, button: Locator) => {
        await button.focus();
        await page.keyboard.down('Space');
      },
      release: (page: Page) => page.keyboard.up('Space'),
    },
  ]) {
    test(`WRK-01: with the menu loaded while ${way} holds its button should open it`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
      const { promise: menuFile, resolve: name } = Promise.withResolvers<string>();
      await mira.route('**/_nuxt/*.js', async (route) => {
        const response = await route.fetch();
        const body = await response.text();
        // Only the menu ends a workshop.
        if (body.includes('workshop.finish')) {
          name(route.request().url());
          await isWanted;
        }
        await route.fulfill({ response, body });
      });
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Long press'));
      const button = page.getByRole('banner').getByRole('button', { name: 'Workshop' });
      await press(page, button);

      letItCome(undefined);
      // Once the page can import it as well, its own import is done, and a picture later it is shown.
      await page.evaluate(
        async (file) => {
          await import(file);
          await new Promise((resolve) => {
            requestAnimationFrame(() => {
              requestAnimationFrame(resolve);
            });
          });
        },
        await menuFile,
      );
      await release(page);

      await expect(page.getByRole('button', { name: 'Start timer' })).toBeVisible();
    });
  }

  const insert = async (page: Page, name: string): Promise<void> => {
    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.getByRole('button', { name, exact: true }).click();
  };
  for (const { search, open, onlyThere } of [
    {
      search: 'Search for a command',
      open: (page: Page) => page.keyboard.press('ControlOrMeta+k'),
      onlyThere: 'palette.results',
    },
    {
      search: 'Search templates',
      open: (page: Page) => insert(page, 'Template'),
      onlyThere: 'templates.categories',
    },
  ]) {
    test(`PER-11, BRD-06: with "${search}" typed into before it has loaded should lose nothing`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
      await mira.route('**/_nuxt/*.js', async (route) => {
        const response = await route.fetch();
        const body = await response.text();
        if (body.includes(onlyThere)) await isWanted;
        await route.fulfill({ response, body });
      });
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Early keys'));
      await leaveFirstNote(page);
      await open(page);

      await page.keyboard.type('note');
      letItCome(undefined);

      await expect(page.getByLabel(search)).toHaveValue('note');
      await expect(page.getByLabel(search)).toBeFocused();
    });
  }
}

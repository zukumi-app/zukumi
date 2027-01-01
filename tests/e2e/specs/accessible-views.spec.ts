import { expect, type Page } from '@playwright/test';
import {
  loseNote,
  networkOf,
  objectOn,
  openBoardPage,
  openBoardSettings,
  openWithUsualTools,
  showBoard,
  statusLine,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, test } from '../fixtures.ts';
import { MockApi, problem } from '../mock-api.ts';
import {
  createBoard,
  giveRight,
  idOf,
  refusedInFirefox,
  test as realTest,
} from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** Checks what is open now in both schemes. */
async function expectAccessibleInBothSchemes(page: Page, hasOverlay = false): Promise<void> {
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expectAccessible(page, hasOverlay);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expectAccessible(page, hasOverlay);
}

test('BAR-08 AK1: with the privacy notice should have no violation', async ({ quietPage, api }) => {
  api.signedOut();

  await quietPage.goto('/privacy');

  await expect(quietPage.getByRole('heading', { name: 'Privacy notice' })).toBeVisible();
  await expectAccessibleInBothSchemes(quietPage);
});

test.describe(() => {
  test.use({ expected: [[/^\[NUXT_E1005\]$/], { scope: 'test' }] });

  test('BAR-08 AK1: with an unknown address should have no violation', async ({ page }) => {
    await new MockApi(page).start();

    await page.goto('/nowhere');

    await expect(page.getByRole('heading', { name: 'This page does not exist' })).toBeVisible();
    await expectAccessibleInBothSchemes(page);
  });

  test('BAR-08 AK1: with a failed start should have no violation', async ({ page }) => {
    const api = await new MockApi(page).start();
    api.on('GET /api/me', () => problem(503, 'unavailable'));

    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Zukumi could not start' })).toBeVisible();
    await expectAccessibleInBothSchemes(page);
  });
});

test('BAR-08 AK1: with a board that does not exist should have no violation', async ({
  quietPage,
  api,
}) => {
  api.on('GET /api/boards/*', () => problem(404, 'not_found'));

  await quietPage.goto('/boards/00000000-0000-4000-8000-000000000101');

  await expect(quietPage.getByRole('alert')).toContainText('This board does not exist');
  await expectAccessibleInBothSchemes(quietPage);
});

/** Opens something on a board with one selected note. */
const onBoard: Readonly<Record<string, (page: Page) => Promise<void>>> = {
  'a note being written': async (page) => {
    await page.keyboard.press('Enter');
    await expect(writingField(page)).toBeFocused();
  },
  'the context menu': async (page) => {
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menu')).toBeVisible();
  },
  'the zoom menu': async (page) => {
    await page.getByRole('button', { name: /^Zoom 100%/ }).click();
    await expect(page.getByRole('menu')).toBeVisible();
  },
  'the dialog for moving': async (page) => {
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Move to …' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  },
  'the list of shortcuts': async (page) => {
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Shortcuts' })).toBeVisible();
  },
  'the settings of the board': async (page) => {
    await openBoardSettings(page);
  },
  'the person menu': async (page) => {
    await page.getByRole('button', { name: /settings/ }).click();
    await expect(page.getByText('Switch person')).toBeVisible();
  },
  'the options for the next note': async (page) => {
    await page.getByRole('button', { name: 'Note', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Note', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  },
  'the details of a shape': async (page) => {
    await page.getByRole('button', { name: 'Shape', exact: true }).click();
    await page.mouse.click(250, 250);
    await page.keyboard.press('Escape');
    const bar = page.getByRole('toolbar', { name: 'Selected objects' });
    await bar.getByRole('button', { name: 'Outline' }).click();
    await expect(page.getByRole('group', { name: 'Line style' })).toBeVisible();
  },
};

const overlays = ['the context menu', 'the zoom menu', 'the details of a shape'];

if (needsServer) {
  for (const [name, open] of Object.entries(onBoard)) {
    realTest(`BAR-08 AK1: with ${name} should have no violation`, async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Accessible');
      const page = await openWithUsualTools(mira, board, 'advanced');
      await writeNotes(page, 'One', 'Two');
      await expect(objectOn(page, 'Note, Straw: Two')).toBeFocused();

      await open(page);

      await expectAccessibleInBothSchemes(page, overlays.includes(name));
    });
  }

  realTest(
    'BAR-08 AK1: with a board that may only be viewed should have no violation',
    async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const aylin = await signIn('aylin');
      const board = await createBoard(mira, baseURL, 'Accessible');
      await writeNotes(await openBoardPage(mira, board), 'One');
      await giveRight(mira, { baseURL, board, person: await idOf(aylin), right: 'view' });
      const page = await aylin.newPage();

      await page.goto(`/boards/${board}`);

      await expect(page.getByText('You can only view this board.')).toBeVisible();
      await expect(objectOn(page, 'Note, Straw: One')).toBeVisible();
      await expectAccessibleInBothSchemes(page);
    },
  );

  realTest.describe(() => {
    realTest.use({
      expected: [
        [/\/live' failed: .*Unexpected response code: 404$/, refusedInFirefox],
        { scope: 'test' },
      ],
    });

    realTest(
      'BAR-08 AK1: with the access taken away should have no violation',
      async ({ signIn, baseURL }) => {
        const mira = await signIn('mira');
        const aylin = await signIn('aylin');
        const board = await createBoard(mira, baseURL, 'Accessible', aylin);
        const page = await openBoardPage(aylin, board);

        await mira.request.delete(`/api/boards/${board}/access/${await idOf(aylin)}`, {
          headers: { origin: baseURL ?? '' },
        });

        await expect(page.getByRole('alertdialog')).toBeVisible();
        await expectAccessibleInBothSchemes(page);
      },
    );
  });

  realTest.describe(() => {
    realTest.use({
      expected: [
        [
          /\/live' failed: HTTP Authentication failed; no valid credentials available$/,
          refusedInFirefox,
        ],
        { scope: 'test' },
      ],
    });

    realTest(
      'BAR-08 AK1: with the session over should have no violation',
      async ({ signIn, openBrowser, baseURL }) => {
        const mira = await signIn('mira');
        const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Accessible'));
        // The same session in another browser, so that this one learns about the end by itself.
        const elsewhere = await openBrowser();
        await elsewhere.addCookies(await mira.cookies());

        const ended = await elsewhere.request.post('/auth/logout', {
          headers: { origin: baseURL ?? '' },
        });

        expect(ended.status()).toBe(204);
        await expect(page.getByRole('alertdialog')).toContainText('Your session has ended.', {
          timeout: 20_000,
        });
        await expectAccessibleInBothSchemes(page);
      },
    );
  });

  realTest(
    'BAR-06 AK2, BAR-08 AK1: with the network gone should say so in words and have no violation',
    async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      const network = await networkOf(page);
      await showBoard(page, await createBoard(mira, baseURL, 'Accessible'));
      await writeNotes(page, 'One');
      await expect(statusLine(page, 'Saved')).toBeVisible();

      network.cut();

      await expect(statusLine(page, /^Offline/)).toBeVisible();
      await expectAccessibleInBothSchemes(page);
    },
  );

  realTest(
    'BAR-08 AK1: with a text that was not saved should have no violation',
    async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const aylin = await signIn('aylin');
      const board = await createBoard(mira, baseURL, 'Accessible', aylin);
      const page = await openBoardPage(mira, board);
      await loseNote(page, await openBoardPage(aylin, board), 'Important');

      await page.getByRole('button', { name: 'Something was not saved' }).click();

      await expect(page.getByRole('dialog')).toContainText('Important');
      await expectAccessibleInBothSchemes(page);
    },
  );
}

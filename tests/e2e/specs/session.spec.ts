import { expect, type Page } from '@playwright/test';
import {
  networkOf,
  objectOn,
  showBoard,
  statusLine,
  untilCaughtUp,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { selectOption, test } from '../fixtures.ts';
import { createBoard, idOf, openPage, refusedInFirefox, test as realTest } from '../real-server.ts';
import { endSoon } from '../session-end.ts';
import { needsServer } from '../stack.ts';

test('PER-06 AK1: with "Same as device" should follow the device at once', async ({
  quietPage,
  api,
}) => {
  api.boards();
  await quietPage.emulateMedia({ colorScheme: 'light' });
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: /settings/ }).click();
  await selectOption(quietPage, 'Colour scheme', 'Dark');
  await expect(quietPage.locator('html')).toHaveClass(/dark/);
  await selectOption(quietPage, 'Colour scheme', 'Same as device');
  await expect(quietPage.locator('html')).not.toHaveClass(/dark/);

  await quietPage.emulateMedia({ colorScheme: 'dark' });

  await expect(quietPage.locator('html')).toHaveClass(/dark/);
});

test('PER-06 AK1: with a scheme chosen should ignore the device', async ({ quietPage, api }) => {
  api.boards();
  await quietPage.emulateMedia({ colorScheme: 'light' });
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: /settings/ }).click();
  await selectOption(quietPage, 'Colour scheme', 'Light');

  await quietPage.emulateMedia({ colorScheme: 'dark' });

  await expect(quietPage.locator('html')).not.toHaveClass(/dark/);
});

test.describe(() => {
  test.use({ followsDevice: false, expected: [[/^\[NUXT_E1005\]$/], { scope: 'test' }] });

  const invitation = {
    state: 'open',
    boardName: 'Tool wall',
    invitedBy: 'Jonas Perlich',
    right: 'edit',
    guests: 'allowed',
    defaultLanguage: 'en',
    you: 'unknown',
  };
  const places = [
    ['the overview', '/', true, /Mira/],
    ['the sign-in page', '/sign-in', false, 'Who would you like to be?'],
    ['an invitation', '/join#secret-part', false, 'Tool wall'],
    ['an unknown address', '/nowhere', true, 'This page does not exist'],
  ] as const;

  for (const [name, path, isSignedIn, heading] of places) {
    test(`PER-06 AK1: with nothing chosen on a dark device should show ${name} light from the start`, async ({
      quietPage,
      api,
    }) => {
      // The real answer leaves out nothing. Here the page itself fills in what nobody has chosen.
      api.boards().prefers({ colorScheme: undefined });
      api.on('POST /api/invitations', () => ({ body: invitation }));
      if (!isSignedIn) api.signedOut();
      await quietPage.emulateMedia({ colorScheme: 'dark' });
      await quietPage.addInitScript(() => {
        new MutationObserver(() => {
          const { classList, dataset } = document.documentElement;
          if (classList.contains('dark')) dataset['wasDark'] = 'true';
        }).observe(document, { attributes: true, attributeFilter: ['class'], subtree: true });
      });

      await quietPage.goto(path);

      await expect(quietPage.getByRole('heading', { name: heading })).toBeVisible();
      await expect(quietPage.locator('html')).toHaveClass(/light/);
      await expect(quietPage.locator('html')).not.toHaveAttribute('data-was-dark');
      expect(await quietPage.evaluate(() => localStorage.getItem('zukumi-scheme'))).toBeNull();
    });
  }
});

/** Names the time, because the warning stays while the time goes on. */
const sessionEnds = /^Your session ends at \d\d:\d\d\.$/;

/** Everything the browser has stored under a name with this id, in all the places the app uses. */
async function storedFor(page: Page, person: string): Promise<string[]> {
  return page.evaluate(async (id) => {
    const settled = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(request.error ?? new Error('The database did not answer'));
        };
      });
    const names = [...Object.keys(localStorage), ...Object.keys(sessionStorage)];
    for (const { name = '' } of await indexedDB.databases()) {
      const database = await settled(indexedDB.open(name));
      for (const store of database.objectStoreNames) {
        const keys = await settled(database.transaction(store).objectStore(store).getAllKeys());
        names.push(...keys.map((key) => `${name}/${store}/${JSON.stringify(key)}`));
      }
      database.close();
    }
    return names.filter((name) => name.includes(id));
  }, person);
}

if (needsServer) {
  realTest(
    'ZUG-02 AK3: with two clicks in the person menu should be signed in as the other person',
    async ({ signIn }) => {
      const mira = await signIn('mira');
      const aylin = await idOf(await signIn('aylin'));
      const page = await openPage(mira, '/');
      await page.getByRole('button', { name: /Mira Sandhoff, settings/ }).click();

      await page.getByRole('button', { name: 'Aylin Torun' }).click();

      await expect(page.getByRole('button', { name: /Aylin Torun, settings/ })).toBeVisible();
      expect(await idOf(mira)).toBe(aylin);
    },
  );

  realTest(
    'ZUG-03 AK1: with "Sign out" on an open board should leave nothing of the person in the browser',
    async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const person = await idOf(mira);
      const page = await mira.newPage();
      await showBoard(page, await createBoard(mira, baseURL, 'Tool wall'));
      await writeNotes(page, 'Bring the ladder');
      await expect(statusLine(page, 'Saved')).toBeVisible();
      // Otherwise the end would prove nothing.
      await expect.poll(() => storedFor(page, person)).not.toEqual([]);
      await page.getByRole('button', { name: /Mira Sandhoff, settings/ }).click();

      await page.getByRole('button', { name: 'Sign out', exact: true }).click();

      await expect(page).toHaveURL(/\/sign-in/);
      await expect.poll(() => storedFor(page, person)).toEqual([]);
      expect((await mira.request.get('/api/me')).status()).toBe(401);
    },
  );

  realTest(
    'ZUG-03 AK1: with the session about to end should offer to sign in in a second window',
    async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await endSoon(page);
      await showBoard(page, await createBoard(mira, baseURL, 'Long workshop'));
      await expect(page.getByText(sessionEnds)).toBeVisible();
      const opening = page.waitForEvent('popup');

      await page.getByRole('button', { name: 'Sign in again' }).click();

      const second = await opening;
      await expect(second.getByRole('heading', { level: 1 })).toHaveText(
        'Who would you like to be?',
      );
      await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
    },
  );

  realTest(
    'ZUG-03 AK1: with the session about to end should warn on every page until somebody acts',
    async ({ signIn }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await page.clock.install();
      await endSoon(page);
      await page.goto('/');
      const warning = page.getByText(sessionEnds);
      await expect(warning).toBeVisible();

      await page.clock.runFor(60_000);

      await expect(warning).toBeVisible();
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(warning).toHaveCount(0);
    },
  );

  realTest(
    'ZUG-03 AK2: with the session over and the same person back should connect the open board and send what waited',
    async ({ signIn, openBrowser, baseURL }) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Long workshop');
      const page = await mira.newPage();
      const network = await networkOf(page);
      await Promise.all([untilCaughtUp(page), showBoard(page, board)]);
      await expect(writingField(page)).toBeFocused();
      // The same session in another browser, so that it can end while this one has no connection.
      const elsewhere = await openBrowser();
      await elsewhere.addCookies(await mira.cookies());
      network.cut();
      await page.keyboard.type('Half a sentence');
      await expect(statusLine(page, /^Offline.* 1 object/)).toBeVisible();
      const headers = { origin: baseURL ?? '' };
      expect((await elsewhere.request.post('/auth/logout', { headers })).status()).toBe(204);
      // The pauses between attempts grow while the connection is gone.
      await expect(page.getByRole('alertdialog')).toContainText('Your session has ended.', {
        timeout: 20_000,
      });
      network.restore();
      const opening = page.waitForEvent('popup');
      await page.getByRole('button', { name: 'Sign in again' }).click();
      const second = await opening;

      await second.getByRole('button', { name: 'Mira Sandhoff' }).click();

      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await expect(statusLine(page, 'Saved')).toBeVisible();
      const other = await openPage(await signIn('mira'), `/boards/${board}`);
      await expect(objectOn(other, 'Note, Straw: Half a sentence')).toBeVisible();
    },
  );

  for (const [name, endsSoonAgain] of [
    ['a session that lasts should no longer warn', false],
    ['another session about to end should warn about that one', true],
  ] as const) {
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
        `ZUG-03 AK2: with the session over after the warning and ${name}`,
        async ({ signIn, openBrowser, baseURL }) => {
          const mira = await signIn('mira');
          const page = await mira.newPage();
          await endSoon(page);
          await showBoard(page, await createBoard(mira, baseURL, 'Long workshop'));
          const warning = page.getByText(sessionEnds);
          await expect(warning).toBeVisible();
          const elsewhere = await openBrowser();
          await elsewhere.addCookies(await mira.cookies());
          const headers = { origin: baseURL ?? '' };
          expect((await elsewhere.request.post('/auth/logout', { headers })).status()).toBe(204);
          const ended = page.getByRole('alertdialog');
          await expect(ended).toContainText('Your session has ended.', { timeout: 20_000 });
          await expect(warning).toHaveCount(0);
          if (!endsSoonAgain) await page.unroute('**/api/me');
          const opening = page.waitForEvent('popup');
          await ended.getByRole('button', { name: 'Sign in again' }).click();
          const second = await opening;
          const answer = page.waitForResponse('**/api/me');

          await second.getByRole('button', { name: 'Mira Sandhoff' }).click();

          await expect(ended).toHaveCount(0);
          await answer;
          await expect(statusLine(page, 'Saved')).toBeVisible();
          await expect(warning).toHaveCount(endsSoonAgain ? 1 : 0);
        },
      );
    });
  }

  realTest(
    'ZUG-03 AK1: with the second window used should close it and leave the board as it is',
    async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await endSoon(page);
      await showBoard(page, await createBoard(mira, baseURL, 'Long workshop'));
      await expect(writingField(page)).toBeFocused();
      await page.keyboard.type('Half a sentence');
      const opening = page.waitForEvent('popup');
      await page.getByRole('button', { name: 'Sign in again' }).click();
      const second = await opening;
      const closing = second.waitForEvent('close');

      await second.getByRole('button', { name: 'Mira Sandhoff' }).click();

      await closing;
      await expect(objectOn(page, 'Note, Straw: Half a sentence')).toBeVisible();
      await expect(statusLine(page, 'Saved')).toBeVisible();
    },
  );
}

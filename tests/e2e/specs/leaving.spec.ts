import { expect, type Page, type Response } from '@playwright/test';
import { longList } from '../../../apps/web/app/overview/arrange.ts';
import { isRecord } from '../../../scripts/json.ts';
import { answerOf } from '../answers.ts';
import {
  leaveFirstNote,
  networkOf,
  objectOn,
  openBoardPage,
  showBoard,
  statusLine,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { clearingAnswers, isStored, lookAtPicture } from '../browser-cache.ts';
import { inkOn } from '../pixels.ts';
import { createBoard, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** What the sign-in page needs, and databases that may stay as long as they are empty. */
const mayStay = [
  'cookie zukumi-language',
  'cookie zukumi-shown-language',
  'localStorage zukumi-scheme',
  'database zukumi',
  'database zukumi-hidden-notes',
  'database zukumi-pictures',
];

/** An invented picture: a plain red area of 60 by 40 pixels. */
const redArea = Buffer.from(
  'R0lGODlhPAAoAIAAAExpcbVBKyH5BAUAAAAALAAAAAA8ACgAAAIyjI+py+0Po5y02ouz3rz7D4biSJbmiabqyrbuC8fyTNf2jef6zvf+DwwKh8Si8YjUFQAAOw==',
  'base64',
);

/** Whatever is left in any storage of the browser and is not expected there. */
async function leftovers(page: Page): Promise<string[]> {
  const cookies = await page.context().cookies();
  const stored = await page.evaluate(async () => {
    const settled = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(request.error ?? new Error('The database did not answer'));
        };
      });
    const names = [
      ...Object.keys(localStorage).map((key) => `localStorage ${key}`),
      ...Object.keys(sessionStorage).map((key) => `sessionStorage ${key}`),
      ...(await caches.keys()).map((key) => `cache ${key}`),
    ];
    for (const { name = '' } of await indexedDB.databases()) {
      names.push(`database ${name}`);
      const database = await settled(indexedDB.open(name));
      for (const store of database.objectStoreNames) {
        const count = await settled(database.transaction(store).objectStore(store).count());
        if (count > 0) names.push(`entries in ${name}/${store}`);
      }
      database.close();
    }
    return names;
  });
  const names = [...cookies.map(({ name }) => `cookie ${name}`), ...stored];
  return names.filter((name) => !mayStay.includes(name));
}

/** Leaves traces the way people do, and those that would take a whole workshop directly. */
async function leaveTraces(page: Page): Promise<void> {
  await writeNotes(page, 'Bring the ladder');
  await expect(statusLine(page, 'Saved')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+k');
  const search = page.getByRole('combobox', { name: 'Search for a command' });
  await search.fill('Show everything');
  await page.keyboard.press('Enter');
  await expect(search).toHaveCount(0);
  await page.evaluate(() => {
    for (const key of [
      'export',
      'print',
      'more-used',
      'seen-vote',
      'added-later',
      'many-teams',
      'any-team',
    ]) {
      localStorage.setItem(`zukumi-${key}`, 'something');
    }
    localStorage.setItem('zukumi-scheme', 'dark');
  });
  // Otherwise the end would prove nothing.
  expect((await leftovers(page)).join('\n')).toContain('localStorage zukumi-palette/');
}

/** Waits for all of a long list, as Firefox reports parts it was still loading when the page went away. */
async function overviewLoaded(page: Page, boards: Response): Promise<void> {
  // Others may have opened more boards meanwhile, so none of them is sure to be listed by name.
  await expect(page.getByRole('article').first()).toBeVisible();
  const { items, next } = await answerOf(boards, isRecord);
  if (next === null && Array.isArray(items) && items.length < longList) return;
  await expect(page.getByRole('searchbox', { name: 'Filter boards by name' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Show' })).toBeVisible();
}

/** What the overview asks for first. To be called before the page goes there. */
const firstBoards = (page: Page): Promise<Response> =>
  page.waitForResponse(/\/api\/boards\?sort=visited/);

async function signOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: /settings and sign out/ }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
}

if (needsServer) {
  test('ZUG-03 AK1: with the person signed out should leave nothing in the browser but language and colour scheme', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await leaveTraces(page);

    await signOut(page);

    await expect(page).toHaveURL(/sign-in/);
    await expect.poll(() => leftovers(page)).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('zukumi-scheme'))).toBe('dark');
  });

  test('ZUG-03 AK1: with the person signed out in another tab should leave nothing in this one either', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await leaveTraces(page);
    const other = await openPage(mira, '/');

    await signOut(other);

    await expect(page).toHaveURL(/sign-in/);
    await expect.poll(() => leftovers(page)).toEqual([]);
    await expect.poll(() => leftovers(other)).toEqual([]);
  });

  test('ZUG-03 AK1, AK2: with somebody else signed in and out meanwhile should still send what waited for the former person', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const page = await mira.newPage();
    const network = await networkOf(page);
    await showBoard(page, board);
    await expect(writingField(page)).toBeFocused();
    // The same session in another browser, so that it can end while this one has no connection.
    const elsewhere = await openBrowser();
    await elsewhere.addCookies(await mira.cookies());
    network.cut();
    await page.keyboard.type('Bring the ladder');
    await page.keyboard.press('Escape');
    await expect(statusLine(page, /^Offline.* 1 object/)).toBeVisible();
    const headers = { origin: baseURL ?? '' };
    expect((await elsewhere.request.post('/auth/logout', { headers })).status()).toBe(204);
    network.restore();
    await page.goto('/');
    await page.getByRole('button', { name: 'Aylin Torun' }).click();
    await expect(page.getByRole('button', { name: /Aylin Torun, settings/ })).toBeVisible();
    await signOut(page);
    await expect(page).toHaveURL(/sign-in/);
    const boards = firstBoards(page);
    await page.getByRole('button', { name: 'Mira Sandhoff' }).click();
    await expect(page.getByRole('button', { name: /Mira Sandhoff, settings/ })).toBeVisible();
    await overviewLoaded(page, await boards);

    await showBoard(page, board);

    await expect(objectOn(page, 'Note, Straw: Bring the ladder')).toHaveCount(1);
    const other = await openPage(await signIn('mira'), `/boards/${board}`);
    await expect(objectOn(other, 'Note, Straw: Bring the ladder')).toHaveCount(1);
  });

  test('ZUG-03 AK1: with signing out, signing in and changing the person should leave no picture and never have the browser clear its cache', async ({
    signIn,
    baseURL,
  }) => {
    // Without any there is a note to write on instead of the button for a new one.
    await createBoard(await signIn('jonas'), baseURL, 'First board');
    const mira = await signIn('mira');
    const page = await openPage(mira, '/');
    const picture = await lookAtPicture(page, await createBoard(mira, baseURL, 'Tool wall'));
    const clearing = clearingAnswers(mira);

    await signOut(page);
    await expect(page).toHaveURL(/sign-in/);
    expect(await isStored(page, picture)).toBe(false);
    await page.getByRole('button', { name: 'Aylin Torun' }).click();
    await page.getByRole('button', { name: /Aylin Torun, settings/ }).click();
    await page.getByRole('button', { name: 'Jonas Perlich' }).click();

    await expect(page.getByRole('button', { name: /Jonas Perlich, settings/ })).toBeVisible();
    // The boards are there, and with them every answer to signing in.
    await expect(page.getByRole('heading', { level: 1, name: /Jonas/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New board' })).toBeVisible();
    await expect(page.getByRole('article').first()).toBeVisible();
    expect(clearing).toEqual([]);
  });

  test('ZUG-03 AK1: with a picture shown on a board should not store it, and load it again after signing in', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Bring the ladder');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.getByRole('button', { name: 'Image', exact: true }).click();
    await (await chooser).setFiles({ name: 'ladder.gif', mimeType: 'image/gif', buffer: redArea });
    const picture = objectOn(page, /^Image/);
    await expect(picture).toBeVisible();
    await expect(statusLine(page, 'Saved')).toBeVisible();
    const loaded: string[] = [];
    page.on('response', (response) => {
      const { pathname } = new URL(response.url());
      const isPicture = pathname.startsWith(`/api/boards/${board}/media/`);
      if (isPicture && response.status() === 200) loaded.push(pathname);
    });
    // A place without its picture is grey.
    const colour = async () => (await inkOn(picture)).colour;

    await showBoard(page, board);
    await expect.poll(colour).toBeGreaterThan(100);
    expect(loaded).toHaveLength(1);
    expect(await isStored(page, loaded[0] ?? '')).toBe(false);
    await signOut(page);
    await expect(page).toHaveURL(/sign-in/);
    const boards = firstBoards(page);
    await page.getByRole('button', { name: 'Mira Sandhoff' }).click();
    await overviewLoaded(page, await boards);
    // Other tests have boards with the same name.
    await page.locator(`a[href="/boards/${board}"]`).first().click();

    await expect.poll(colour).toBeGreaterThan(100);
    expect(loaded).toHaveLength(2);
  });

  test('ZUG-02 AK3: with another person chosen should not pass on what the former one used', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await leaveTraces(page);
    await page.getByRole('button', { name: /settings and sign out/ }).click();

    await page.getByRole('button', { name: 'Aylin Torun' }).click();

    await expect(page.getByRole('button', { name: /Aylin Torun, settings/ })).toBeVisible();
    const kept = await page.evaluate(() => Object.entries(localStorage));
    // The overview writes these two for the new person once their teams are there.
    const own = ['zukumi-many-teams yes', 'zukumi-any-team yes'];
    expect(
      kept
        .filter(([key]) => key !== 'zukumi-scheme')
        .map((entry) => entry.join(' '))
        .filter((entry) => !own.includes(entry)),
    ).toEqual([]);
  });

  test('ZUG-03: with a session run out and somebody else signed in should keep the habits of both apart', async ({
    signIn,
    baseURL,
  }) => {
    // Without any board the overview shows a note to write on instead of a card.
    await createBoard(await signIn('aylin'), baseURL, 'Shelf plan');
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await leaveTraces(page);
    await mira.clearCookies({ name: /zukumi_session/ });
    await page.goto('/');
    const boards = firstBoards(page);
    await page.getByRole('button', { name: 'Aylin Torun' }).click();
    await expect(page.getByRole('button', { name: /Aylin Torun, settings/ })).toBeVisible();
    await overviewLoaded(page, await boards);

    await showBoard(page, await createBoard(mira, baseURL, 'Shelf'));
    // In a text the same keys make a link.
    await leaveFirstNote(page);
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox', { name: 'Search for a command' }).fill('Show everything');
    await page.keyboard.press('Enter');

    const kept = await page.evaluate(() => Object.keys(localStorage));
    expect(kept.filter((key) => key.startsWith('zukumi-palette/'))).toHaveLength(2);
  });
}

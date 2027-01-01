import { expect, type BrowserContext, type Page } from '@playwright/test';
import { objectOn, untilCaughtUp, writeNotes, writingField } from '../board-page.ts';
import { clearingAnswers, isStored, lookAtPicture } from '../browser-cache.ts';
import { expectAccessible, selectOption } from '../fixtures.ts';
import { createBoard, openPage, test } from '../real-server.ts';
import { endSoon } from '../session-end.ts';
import { needsServer } from '../stack.ts';
import { createLink, join, type Link } from '../support/guests.ts';

async function revoke(
  owner: BrowserContext,
  baseURL: string | undefined,
  board: string,
  { id }: Link,
): Promise<void> {
  const response = await owner.request.delete(`/api/boards/${board}/links/${id}`, {
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(204);
}

/** Creates the link where people do it, and reads it from the field next to the button. */
async function copyLink(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Share Tool wall' }).click();
  await selectOption(page, 'People with the link', 'Can edit');
  await page.getByRole('button', { name: 'Copy link' }).click();
  const field = page.getByLabel('Address of the link');
  await expect(field).toHaveValue(/\/join#.+/);
  const { pathname, hash } = new URL(await field.inputValue());
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  return pathname + hash;
}

/** Only a guest who is connected learns from the server that the visit ends. */
async function joinConnected(guest: BrowserContext, link: Link): Promise<Page> {
  const connected = guest.waitForEvent('page').then(untilCaughtUp);
  const [page] = await Promise.all([join(guest, link), connected]);
  return page;
}

/** On a board that is not empty, a note begins with its tool. */
async function placeNote(page: Page, text: string): Promise<void> {
  await page
    .getByRole('toolbar', { name: 'Tools' })
    .getByRole('button', { name: 'Note', exact: true })
    .click();
  await page.mouse.click(300, 250);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
}

async function openMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Pia Lindgren (guest), settings' }).click();
  await expect(page.getByRole('button', { name: 'Leave board' })).toBeVisible();
}

if (needsServer) {
  test('BAR-02 AK4: with the first Tab after joining should offer the board as a list', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await writeNotes(await openPage(mira, `/boards/${board}`), 'Label shelves');
    const guest = await join(await openBrowser(), await createLink(mira, baseURL, board));

    await guest.keyboard.press('Tab');

    await expect(guest.getByRole('button', { name: 'Open as list' })).toBeFocused();
  });

  test('ZUG-04 AK1, ZUG-06 AK1, AK7: with a link from the dialog should invite, write together and remove', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const page = await openPage(mira, `/boards/${board}`);
    await writeNotes(page, 'Label shelves');
    const path = await copyLink(page);

    const guest = await join(await openBrowser(), { path });
    await expect(objectOn(guest, /Label shelves/)).toBeAttached();
    await placeNote(guest, 'Bring the ladder');
    await expect(objectOn(page, /Bring the ladder/)).toBeAttached();
    await page.getByRole('button', { name: 'Share Tool wall' }).click();
    await page.getByRole('button', { name: 'Remove Pia Lindgren (guest)' }).click();

    await expect(guest.getByRole('alertdialog')).toContainText('You no longer have access');
    await expect(page.getByText('this person can come back under another name')).toBeVisible();
    // Behind an open dialog nothing can be found.
    await page.keyboard.press('Escape');
    await expect(objectOn(page, /Bring the ladder/)).toBeAttached();
  });

  test('ZUG-06 AK1, AK3: with a link and a name should write along and be named as a guest', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const link = await createLink(mira, baseURL, board);
    const guest = await join(await openBrowser(), link);

    await writeNotes(guest, 'Bring the ladder');

    const page = await openPage(mira, `/boards/${board}`);
    await expect(objectOn(page, /Bring the ladder/)).toBeAttached();
    await page.getByRole('button', { name: '2 people here, show all' }).click();
    const people = page.getByRole('list', { name: 'People on this board' });
    await expect(people.getByText('Pia Lindgren (guest)')).toBeVisible();
  });

  test('ZUG-03, ZUG-06: with a guest joining after the session of somebody else has expired should not keep their pictures', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const link = await createLink(mira, baseURL, board);
    const page = await openPage(mira, `/boards/${board}`);
    const picture = await lookAtPicture(page, board);
    // The browser drops the cookie by itself once its time is up.
    await mira.clearCookies({ name: 'zukumi_session' });
    await page.close();
    const clearing = clearingAnswers(mira);

    const guest = await join(mira, link);

    expect(await isStored(guest, picture)).toBe(false);
    expect(clearing).toEqual([]);
  });

  test('ZUG-03: with a picture looked at should never store it, not even while the person is signed in', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openPage(mira, '/');

    const picture = await lookAtPicture(page, await createBoard(mira, baseURL, 'Tool wall'));

    // The files of the application may stay. They show that a stored answer would be found.
    const script = await page.evaluate(() =>
      document.querySelector('script[src]')?.getAttribute('src'),
    );
    expect(await isStored(page, script ?? '')).toBe(true);
    expect(await isStored(page, picture)).toBe(false);
  });

  test('ZUG-03: with another person chosen should have no picture of the former one', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openPage(mira, '/');
    const picture = await lookAtPicture(page, await createBoard(mira, baseURL, 'Tool wall'));

    await page.getByRole('button', { name: /settings and sign out/ }).click();
    await page.getByRole('button', { name: 'Aylin Torun' }).click();

    await expect(page.getByRole('button', { name: /Aylin Torun, settings/ })).toBeVisible();
    expect(await isStored(page, picture)).toBe(false);
  });

  test('ZUG-06 AK4: with the link opened again should be the same guest without a name', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const link = await createLink(mira, baseURL, board);
    const guest = await join(await openBrowser(), link);

    const again = await openPage(guest.context(), link.path);

    await expect(again).toHaveURL(new RegExp(`/boards/${board}$`));
    // An empty board takes the focus once it is there, which closes menus.
    await expect(writingField(again)).toBeFocused();
    await openMenu(again);
  });

  test('ZUG-06 AK2: with a guest on the overview should lead back to the board', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const guest = await join(await openBrowser(), await createLink(mira, baseURL, board));
    // Leaving earlier ends the loading of the typeface, which Firefox reports as an error.
    await guest.evaluate(async () => {
      await document.fonts.ready;
    });

    await guest.goto('/');

    await expect(guest).toHaveURL(new RegExp(`/boards/${board}$`));
  });

  test('ZUG-06 AK2: with a guest should offer neither the overview nor other people', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const guest = await join(await openBrowser(), await createLink(mira, baseURL, board));

    await openMenu(guest);

    await expect(guest.getByRole('link', { name: 'To the overview' })).toHaveCount(0);
    await expect(guest.getByText('Switch person')).toHaveCount(0);
    await expect(guest.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
    await expectAccessible(guest);
  });

  test('WRK-01 AK1: with a guest named for the board should let them facilitate from then on', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const host = await openPage(mira, `/boards/${board}`);
    await writeNotes(host, 'Saw');
    const guest = await join(await openBrowser(), await createLink(mira, baseURL, board));
    const menu = guest.getByRole('button', { name: 'Workshop', exact: true });
    await expect(guest.getByRole('banner').getByText('Saved', { exact: true })).toBeVisible();
    await expect(menu).toHaveCount(0);
    await host.getByRole('button', { name: 'Workshop', exact: true }).click();
    await host.getByRole('button', { name: 'Who may facilitate …' }).click();
    const dialog = host.getByRole('dialog', { name: 'Who may facilitate?' });
    await dialog.getByRole('checkbox', { name: 'Pia Lindgren (guest)' }).click();

    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect(menu).toBeVisible();
    await guest.reload();
    await expect(menu).toBeVisible();
  });

  test('ZUG-06 AK7: with somebody who may only edit should let them remove a guest with two clicks', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Tool wall', aylin);
    const guest = await join(await openBrowser(), await createLink(mira, baseURL, board));
    const moderator = await openPage(aylin, `/boards/${board}`);
    await moderator.getByRole('button', { name: '2 people here, show all' }).click();

    await moderator.getByRole('button', { name: 'Remove Pia Lindgren (guest)' }).click();

    await expect(guest.getByRole('alertdialog')).toContainText('no longer have access');
    const panel = moderator.getByRole('complementary', { name: 'People' });
    await expect(panel).toContainText('Pia Lindgren (guest) no longer has access.');
    await expect(panel).toContainText(
      'With the same link, this person can come back under another name.',
    );
    // Only whoever may share the board can replace its link.
    await expect(panel.getByRole('button', { name: 'Replace link' })).toHaveCount(0);
  });

  test('ZUG-04 AK3: with the link revoked should end the visit and say whom to ask', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const link = await createLink(mira, baseURL, board);
    const guest = await joinConnected(await openBrowser(), link);
    await expect(guest.getByRole('banner').getByText('Saved', { exact: true })).toBeVisible();

    await revoke(mira, baseURL, board, link);

    const ended = guest.getByRole('alertdialog');
    await expect(ended).toContainText('You no longer have access to this board.');
    await expect(ended).toContainText('ask Mira Sandhoff');
    await expect(ended.getByRole('link')).toHaveCount(0);
  });

  test('ZUG-04 AK3: with the access withdrawn after the warning should no longer name a later end', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const link = await createLink(mira, baseURL, board);
    const browser = await openBrowser();
    await endSoon(browser);
    const guest = await joinConnected(browser, link);
    const warning = guest.getByText(/^Your access as a guest ends at \d\d:\d\d\.$/);
    await expect(warning).toBeVisible();

    await revoke(mira, baseURL, board, link);

    await expect(guest.getByRole('alertdialog')).toContainText('You no longer have access');
    await expect(warning).toHaveCount(0);
  });

  test('ZUG-04 AK3: with the link revoked while the board opens should say whom to ask as well', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const link = await createLink(mira, baseURL, board);
    const guest = await openPage(await openBrowser(), link.path);
    const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
    await guest.route('**/document', async (route) => {
      await isWanted;
      await route.continue();
    });
    const isAsked = guest.waitForRequest('**/document');
    await guest.getByLabel('What is your name?').fill('Pia Lindgren');
    await guest.keyboard.press('Enter');
    await isAsked;

    await revoke(mira, baseURL, board, link);
    letItCome(undefined);

    const ended = guest.getByRole('alertdialog');
    await expect(ended).toContainText('You no longer have access to this board.');
    await expect(ended).toContainText('ask Mira Sandhoff');
  });

  test('ZUG-04 AK3: with the link revoked before anything of the board is there should say whom to ask as well', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const link = await createLink(mira, baseURL, board);
    const guest = await openPage(await openBrowser(), link.path);
    const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
    await guest.route(new RegExp(`/api/boards/${board}(/document)?$`), async (route) => {
      await isWanted;
      await route.continue();
    });
    const isAsked = guest.waitForRequest(`**/api/boards/${board}`);
    await guest.getByLabel('What is your name?').fill('Pia Lindgren');
    await guest.keyboard.press('Enter');
    await isAsked;

    await revoke(mira, baseURL, board, link);
    letItCome(undefined);

    const ended = guest.getByRole('alertdialog');
    await expect(ended).toContainText('You no longer have access to this board.');
    await expect(ended).toContainText('ask Mira Sandhoff');
  });

  test('ZUG-04 AK3: with the link revoked after the warning while the board opens should no longer name a later end', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const link = await createLink(mira, baseURL, board);
    const browser = await openBrowser();
    await endSoon(browser);
    const guest = await openPage(browser, link.path);
    const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
    await guest.route('**/document', async (route) => {
      await isWanted;
      await route.continue();
    });
    const isAsked = guest.waitForRequest('**/document');
    await guest.getByLabel('What is your name?').fill('Pia Lindgren');
    await guest.keyboard.press('Enter');
    await isAsked;
    const warning = guest.getByText(/^Your access as a guest ends at \d\d:\d\d\.$/);
    await expect(warning).toBeVisible();

    await revoke(mira, baseURL, board, link);
    letItCome(undefined);

    await expect(guest.getByRole('alertdialog')).toContainText('You no longer have access');
    await expect(warning).toHaveCount(0);
  });

  test('ZUG-06 AK9: with "Leave board" should end the session and forget the local data', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const guest = await join(await openBrowser(), await createLink(mira, baseURL, board));
    await writeNotes(guest, 'Bring the ladder');
    await expect(guest.getByRole('banner').getByText('Saved', { exact: true })).toBeVisible();
    await openMenu(guest);
    await guest.getByRole('button', { name: 'Leave board' }).click();
    await expect(guest.getByText('You need the link')).toBeVisible();
    const clearing = clearingAnswers(guest.context());

    const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
    let asked = 0;
    await guest.route('**/auth/logout', async (route) => {
      asked += 1;
      await isWanted;
      await route.continue();
    });

    const leave = guest.getByRole('button', { name: 'Leave board' });
    await leave.click();

    await expect(guest.getByText('Leaving the board …')).toBeVisible();
    await expect(leave).toBeDisabled();
    await leave.click({ force: true });
    letCome(undefined);
    await expect(guest.getByRole('heading', { name: 'You have left the board' })).toBeVisible();
    expect(asked).toBe(1);
    expect((await guest.context().request.get('/api/me')).status()).toBe(401);
    expect(clearing).toEqual([]);
    const kept = await guest.evaluate(() => Object.keys(sessionStorage).join());
    expect(kept).not.toContain('zukumi-history');
    await expect(writingField(guest)).toHaveCount(0);
  });
}

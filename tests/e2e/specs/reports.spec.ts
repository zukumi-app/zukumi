import { expect, type BrowserContext, type Page } from '@playwright/test';
import {
  chooseWithin,
  clickObject,
  objectOn,
  openBoardPage,
  showBoard,
  tooSmall,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test, type DemoKey } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { answerOf, objectsIn } from '../answers.ts';
import { isRecord } from '../../../scripts/json.ts';

const menuButton = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: /^Workshop/ });
const list = (page: Page) => page.getByRole('complementary', { name: 'Reported content' });
const question = (page: Page) => page.getByRole('dialog', { name: 'Report this content?' });
const sendButton = (page: Page) =>
  question(page).getByRole('button', { name: 'Report', exact: true });
const thanks = (page: Page) => page.getByText('The content has been reported.');

/** The id of the only note, as the board writes it down for assistive technology. */
async function noteOn(page: Page): Promise<string> {
  const id = await objectOn(page, /Rude words/).getAttribute('data-object');
  if (id === null) throw new Error('The note has no id');
  return id;
}

/** Real reports take minutes to arrive, so tests about the list bring one along. */
async function openWithReport(
  page: Page,
  board: string,
  about: { object: string } | { thread: string; comment: string },
): Promise<Page> {
  let reports = [{ id: crypto.randomUUID(), ...about }];
  await page.route(`**/api/boards/${board}/reports**`, async (route) => {
    if (route.request().method() === 'DELETE') {
      reports = [];
      await route.fulfill({ status: 204 });
    } else await route.fulfill({ json: { reports } });
  });
  return showBoard(page, board);
}

async function openReports(page: Page): Promise<void> {
  await expect(menuButton(page)).toHaveAccessibleName('Workshop 1 open report');
  await menuButton(page).click();
  await page.getByRole('button', { name: '1 open report', exact: true }).click();
  await expect(list(page)).toBeVisible();
}

/** Starts a comment over HTTP, for tests about what follows. */
async function putComment(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
  words: string,
): Promise<{ thread: string; comment: string }> {
  const [thread, comment] = [crypto.randomUUID(), crypto.randomUUID()];
  const response = await context.request.post(`/api/boards/${board}/comments`, {
    data: {
      id: thread,
      comment,
      anchor: { type: 'point', at: { x: -150, y: -150 } },
      body: [{ type: 'text', text: words }],
    },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.ok()).toBe(true);
  return { thread, comment };
}

if (needsServer) {
  /** Mira owns a board with one note, which Emil may only view. */
  async function rudeBoard(
    signIn: (person: DemoKey) => Promise<BrowserContext>,
    baseURL: string | undefined,
  ) {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Tool wall');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    const host = await openBoardPage(mira, board);
    await writeNotes(host, 'Rude words');
    // Whoever may only view has no tools, so the page is ready as soon as the note is there.
    const guest = await emil.newPage();
    await guest.goto(`/boards/${board}`);
    await expect(objectOn(guest, /Rude words/)).toBeVisible({ timeout: 15_000 });
    return { board, mira, emil, host, guest };
  }

  async function askToReport(page: Page): Promise<void> {
    await clickObject(page, /Rude words/);
    await page.keyboard.press('Shift+F10');
    await chooseWithin(page, 'More', 'Report content …');
    await expect(question(page)).toBeVisible();
  }

  test('ZUS-11 AK1, AK6: with the menu of a note should say who will see it, then report it', async ({
    signIn,
    baseURL,
  }) => {
    const { guest } = await rudeBoard(signIn, baseURL);
    await askToReport(guest);
    await expect(question(guest)).toContainText(
      'Whoever may facilitate on this board will see the content after a few minutes.',
    );
    await expect(question(guest)).toContainText('Zukumi does not store who reported it.');

    await sendButton(guest).click();

    await expect(thanks(guest)).toBeVisible();
    await expect(question(guest)).toHaveCount(0);
  });

  test('ZUS-11 AK1: with the keyboard only should report the selected note', async ({
    signIn,
    baseURL,
  }) => {
    const { guest } = await rudeBoard(signIn, baseURL);
    // The board only learns about a focus that comes with the keys.
    await expect(async () => {
      await guest.keyboard.press('Tab');
      await expect(objectOn(guest, /Rude words/)).toBeFocused({ timeout: 250 });
    }).toPass();
    await guest.keyboard.press('Shift+F10');
    await expect(guest.getByRole('menuitem').first()).toBeFocused();
    await guest.keyboard.type('More');
    await guest.keyboard.press('Enter');
    await expect(guest.getByRole('menu')).toHaveCount(2);
    await guest.keyboard.type('Report');
    await guest.keyboard.press('Enter');
    await expect(question(guest)).toBeVisible();
    await sendButton(guest).focus();

    await guest.keyboard.press('Enter');

    await expect(thanks(guest)).toBeVisible();
  });

  test('ZUS-11 AK1: with the focus set by a screen reader should open the menu of the note', async ({
    signIn,
    baseURL,
  }) => {
    const { guest } = await rudeBoard(signIn, baseURL);
    await objectOn(guest, /Rude words/).focus();

    await guest.keyboard.press('Shift+F10');

    await guest.getByRole('menuitem', { name: 'More', exact: true }).click();
    await expect(guest.getByRole('menuitem', { name: 'Report content …' })).toBeVisible();
  });

  test('ZUS-11 AK4: with the link of a notification should open the reports, but only for who may see them', async ({
    signIn,
    baseURL,
  }) => {
    const { board, mira, emil } = await rudeBoard(signIn, baseURL);
    const [page, other] = [await mira.newPage(), await emil.newPage()];

    await page.goto(`/boards/${board}#reports`);
    await other.goto(`/boards/${board}#reports`);

    await expect(list(page)).toBeVisible();
    await expect(page).not.toHaveURL(/#/);
    await expect(objectOn(other, /Rude words/)).toBeVisible();
    await expect(list(other)).toHaveCount(0);
  });

  test('ZUS-11 AK1: with the menu of a comment should report it, but not an own one', async ({
    signIn,
    baseURL,
  }) => {
    const { board, mira, host, guest } = await rudeBoard(signIn, baseURL);
    await putComment(mira, baseURL, board, 'Rude answer');
    for (const page of [host, guest]) {
      await page.locator('[data-pin]').filter({ visible: true }).click();
      await page.getByRole('log').getByText('Rude answer').waitFor();
    }
    await guest.getByRole('button', { name: /^Options for the comment by Mira/ }).click();
    await guest.getByRole('menuitem', { name: 'Report …' }).click();

    await sendButton(guest).click();

    await expect(thanks(guest)).toBeVisible();
    await host.getByRole('button', { name: /^Options for the comment by Mira/ }).click();
    await expect(host.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
    await expect(host.getByRole('menuitem', { name: 'Report …' })).toHaveCount(0);
  });

  test('ZUS-11 AK2: with a report just made should not show it yet, because that would tell who it was', async ({
    signIn,
    baseURL,
  }) => {
    const { board, host, guest } = await rudeBoard(signIn, baseURL);
    await askToReport(guest);
    await sendButton(guest).click();
    await expect(thanks(guest)).toBeVisible();
    const answer = host.waitForResponse(`**/api/boards/${board}/reports`);

    await host.reload();

    expect(await (await answer).json()).toEqual({ reports: [] });
    await expect(menuButton(host)).toHaveAccessibleName('Workshop');
  });

  test('ZUS-11 AK2: with a report dealt with should leave the list and keep the note', async ({
    signIn,
    baseURL,
  }) => {
    const { board, mira, host } = await rudeBoard(signIn, baseURL);
    const page = await openWithReport(await mira.newPage(), board, { object: await noteOn(host) });
    await openReports(page);

    await list(page).getByRole('button', { name: 'Done: Rude words' }).click();

    await expect(list(page).getByText('There are no open reports.')).toBeVisible();
    await expect(menuButton(page)).toHaveAccessibleName('Workshop');
    await expect(objectOn(page, /Rude words/)).toBeVisible();
  });

  test('ZUS-11 AK2: with the note deleted from the list should be able to bring it back', async ({
    signIn,
    baseURL,
  }) => {
    const { board, mira, host, guest } = await rudeBoard(signIn, baseURL);
    const page = await openWithReport(await mira.newPage(), board, { object: await noteOn(host) });
    await openReports(page);
    await list(page).getByRole('button', { name: 'Delete: Rude words' }).click();
    await expect(objectOn(guest, /Rude words/)).toHaveCount(0);
    await expect(list(page).getByText('There are no open reports.')).toBeVisible();

    await page.getByRole('button', { name: 'Undo', exact: true }).last().click();

    await expect(objectOn(guest, /Rude words/)).toHaveCount(1);
  });

  test('ZUS-11 AK2: with a reported comment deleted from the list should take it from the board', async ({
    signIn,
    baseURL,
  }) => {
    const { board, mira } = await rudeBoard(signIn, baseURL);
    const about = await putComment(mira, baseURL, board, 'Rude answer');
    const page = await openWithReport(await mira.newPage(), board, about);
    await openReports(page);

    await list(page).getByRole('button', { name: 'Delete: Rude answer' }).click();

    await expect(list(page).getByText('There are no open reports.')).toBeVisible();
    await expect(page.locator('[data-pin]').filter({ visible: true })).toHaveCount(0);
  });

  test('ZUS-11 AK3: with a note nobody has signed reported should say so and name no author', async ({
    signIn,
    baseURL,
  }) => {
    const { board, mira, host } = await rudeBoard(signIn, baseURL);
    const page = await mira.newPage();
    // As after a round without names, which takes much longer to get.
    await page.route(`**/api/boards/${board}/document`, async (route) => {
      const response = await route.fetch();
      const stand = await answerOf(response, isRecord);
      const objects = await objectsIn(response);
      const unsigned = objects.map((object) => ({
        ...object,
        props: { ...object.props, author: null },
      }));
      await route.fulfill({ response, json: { ...stand, objects: unsigned } });
    });
    await openWithReport(page, board, { object: await noteOn(host) });

    await openReports(page);

    await expect(list(page)).toContainText(
      'Written without a name. Zukumi does not know who wrote this.',
    );
    await expect(list(page)).not.toContainText('Mira');
  });

  test('ZUS-11 AK2: with a reported comment chosen in the list should open it', async ({
    signIn,
    baseURL,
  }) => {
    const { board, mira } = await rudeBoard(signIn, baseURL);
    const about = await putComment(mira, baseURL, board, 'Rude answer');
    const page = await openWithReport(await mira.newPage(), board, about);
    await openReports(page);

    await list(page)
      .getByRole('button', { name: /^Rude answer Comment by Mira/ })
      .click();

    await expect(page.getByRole('log')).toContainText('Rude answer');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`BAR-01 AK1: with the ${scheme} scheme should be accessible with question and list open`, async ({
      signIn,
      baseURL,
    }) => {
      const { board, mira, host, guest } = await rudeBoard(signIn, baseURL);
      const about = { object: await noteOn(host) };
      const page = await openWithReport(await mira.newPage(), board, about);
      await page.emulateMedia({ colorScheme: scheme });
      await guest.emulateMedia({ colorScheme: scheme });
      await openReports(page);

      await askToReport(guest);

      await expectAccessible(page);
      await expectAccessible(guest, true);
    });
  }

  test('ZUS-11 AK2: with a phone should show the reported note and make room for it', async ({
    browser,
    signIn,
    baseURL,
  }) => {
    const { board, mira, host } = await rudeBoard(signIn, baseURL);
    const phone = await browser.newContext({
      ...(baseURL !== undefined && { baseURL }),
      hasTouch: true,
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 760 },
    });
    const about = { object: await noteOn(host) };
    const page = await openWithReport(await phone.newPage(), board, about);
    await openReports(page);
    expect(await overflow(page)).toBe(0);
    expect(await tooSmall(page, 24)).toEqual([]);

    await list(page)
      .getByRole('button', { name: /^Rude words/ })
      .tap();

    await expect(list(page)).toHaveCount(0);
    await expect(objectOn(page, /Rude words/)).toBeInViewport({ ratio: 1 });
    await phone.close();
  });
}

import { expect, type BrowserContext, type Page, type WebSocketRoute } from '@playwright/test';
import { objectOn, showBoard, untilCaughtUp, writeNotes, writingField } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const request = (page: Page) => page.getByRole('alertdialog', { name: /new version/i });

/** Opens a new board in a tab whose version the server can stop speaking with. */
async function openTab(
  person: BrowserContext,
  baseURL: string | undefined,
): Promise<{ page: Page; replaceVersion: () => void; loadsNewVersion: () => void }> {
  const page = await person.newPage();
  const open = new Set<WebSocketRoute>();
  let isOld = false;
  await page.routeWebSocket('**/live', (socket) => {
    open.add(socket);
    socket.connectToServer();
    if (isOld) refuse(socket);
  });
  const board = await createBoard(person, baseURL, 'Rollout');
  await Promise.all([untilCaughtUp(page), showBoard(page, board)]);
  return {
    page,
    replaceVersion: () => {
      isOld = true;
      for (const socket of open) refuse(socket);
    },
    loadsNewVersion: () => {
      isOld = false;
    },
  };
}

/** What a server says that no longer speaks the language of this tab. */
function refuse(socket: WebSocketRoute): void {
  socket.send(JSON.stringify({ type: 'bye', reason: 'protocol_unsupported', retryAfterMs: null }));
}

/**
 * Opens a board in a tab that, from a moment on, says hello in the protocol of the version before, as a
 * tab does that was open during the update. The answer comes from the server itself.
 */
async function openOldTab(
  page: Page,
  board: string,
): Promise<{ update: () => Promise<void>; loadsNewVersion: () => void }> {
  const open = new Set<{ page: WebSocketRoute; server: WebSocketRoute }>();
  let isOld = false;
  await page.routeWebSocket('**/live', (socket) => {
    const server = socket.connectToServer();
    open.add({ page: socket, server });
    socket.onMessage((message) => {
      server.send(isOld ? inOldProtocol(message) : message);
    });
  });
  await Promise.all([untilCaughtUp(page), showBoard(page, board)]);
  return {
    update: async () => {
      isOld = true;
      const before = [...open];
      open.clear();
      for (const connection of before) {
        // In this order, because the page would go on sending into a closed connection.
        await connection.page.close({ code: 1012 });
        await connection.server.close();
      }
    },
    loadsNewVersion: () => {
      isOld = false;
    },
  };
}

/** Some browsers keep nothing, for example in a private window. */
async function denyStorage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('Denied', 'SecurityError');
    };
  });
}

/** One red pixel. */
const smallPicture =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function inOldProtocol(message: string | Buffer): string | Buffer {
  return typeof message === 'string'
    ? message.replace(/("type":"hello","protocol":)\d+/, '$15')
    : message;
}

if (needsServer) {
  test('ZUS-06 AK2: with a tab of the version before should ask to load the new one and then send what waited', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = [await signIn('mira'), await signIn('aylin')];
    const board = await createBoard(mira, baseURL, 'Rollout', aylin);
    const page = await mira.newPage();
    const { update, loadsNewVersion } = await openOldTab(page, board);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Before');
    const theirs = await showBoard(await aylin.newPage(), board);
    await expect(objectOn(theirs, 'Note, Straw: Before')).toBeVisible();

    await update();
    await page.keyboard.type(' and after');
    await page.keyboard.press('Escape');

    await expect(request(page)).toBeVisible();
    await expect(objectOn(theirs, 'Note, Straw: Before')).toBeVisible();
    loadsNewVersion();
    await request(page).getByRole('button', { name: 'Update now' }).click();
    await expect(objectOn(theirs, 'Note, Straw: Before and after')).toBeVisible();
    await expect(objectOn(page, 'Note, Straw: Before and after')).toBeVisible();
  });

  test('ZUS-06 AK2: with a new version while writing should ask only afterwards and lose nothing', async ({
    signIn,
    baseURL,
  }) => {
    const { page, replaceVersion, loadsNewVersion } = await openTab(await signIn('mira'), baseURL);
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Before');

    replaceVersion();
    await page.keyboard.type(' and after');

    await expect(writingField(page)).toBeFocused();
    await expect(request(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(request(page)).toBeVisible();
    loadsNewVersion();
    await request(page).getByRole('button', { name: 'Update now' }).click();
    await expect(objectOn(page, 'Note, Straw: Before and after')).toBeVisible();
  });

  test('ZUS-06 AK2: with no local storage should warn of the loss and let the person go back', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await denyStorage(page);
    const { update } = await openOldTab(page, await createBoard(mira, baseURL, 'Rollout'));
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Before');

    await update();
    await page.keyboard.type(' and after');
    await page.keyboard.press('Escape');

    await expect(request(page)).toContainText('They are lost when you update.');
    await expect(request(page)).not.toContainText('Your changes are kept here.');
    await request(page).getByRole('button', { name: 'Close' }).click();
    await expect(request(page)).toHaveCount(0);
    await expect(objectOn(page, 'Note, Straw: Before and after')).toBeVisible();
  });

  test('ZUS-06 AK2: with no local storage and a picture on its way should warn of the loss', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await denyStorage(page);
    await page.route('**/media/**', (route) => route.abort());
    const { update } = await openOldTab(page, await createBoard(mira, baseURL, 'Rollout'));
    await writeNotes(page, 'Repair corner');
    await expect(page.getByRole('banner').getByText('Saved', { exact: true })).toBeVisible();
    const chooser = page.waitForEvent('filechooser');
    const sent = page.waitForRequest('**/media/**');
    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.getByRole('button', { name: 'Image', exact: true }).click();
    const buffer = Buffer.from(smallPicture, 'base64');
    await (await chooser).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer });
    await sent;

    await update();

    await expect(request(page)).toContainText('They are lost when you update.');
  });

  test('ZUS-06 AK2: with a comment not sent should say so and let the person go back to it', async ({
    signIn,
    baseURL,
  }) => {
    const { page, replaceVersion } = await openTab(await signIn('mira'), baseURL);
    await writeNotes(page, 'Repair corner');
    await page.keyboard.press('c');
    await page.keyboard.type('Who has the key?');
    await page.keyboard.press('Escape');

    replaceVersion();

    await expect(request(page)).toContainText('You have started a text that is not saved yet.');
    await request(page).getByRole('button', { name: 'Close' }).click();
    await expect(request(page)).toHaveCount(0);
    await objectOn(page, 'Note, Straw: Repair corner').focus();
    await page.keyboard.press('c');
    await expect(page.getByRole('textbox', { name: /comment/i })).toHaveValue('Who has the key?');
  });

  for (const { draft, open } of [
    { draft: 'Instructions', open: null },
    { draft: 'Question', open: 'Start vote' },
  ]) {
    test(`ZUS-06 AK2: with a draft in ${draft} should say so and let the person go back to it`, async ({
      signIn,
      baseURL,
    }) => {
      const { page, replaceVersion } = await openTab(await signIn('mira'), baseURL);
      const field = page.getByRole('textbox', { name: draft });
      const openDraft = async () => {
        await page.getByRole('button', { name: 'Workshop', exact: true }).click();
        if (open !== null) await page.getByRole('button', { name: open }).click();
      };
      await page.keyboard.press('Escape');
      await openDraft();
      await field.fill('What comes first?');
      await page.keyboard.press('Escape');
      await expect(field).toHaveCount(0);

      replaceVersion();

      await expect(request(page)).toContainText('You have started a text that is not saved yet.');
      await request(page).getByRole('button', { name: 'Close' }).click();
      await expect(request(page)).toHaveCount(0);
      await openDraft();
      await expect(field).toHaveValue('What comes first?');
    });
  }
}

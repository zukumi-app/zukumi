import { expect, type BrowserContext, type Page, type WebSocketRoute } from '@playwright/test';
import { objectOn, showBoard, writeNotes, writingField } from '../board-page.ts';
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
  await showBoard(page, await createBoard(person, baseURL, 'Rollout'));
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

if (needsServer) {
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

    await expect(request(page)).toContainText('You have an unsent comment.');
    await request(page).getByRole('button', { name: 'Close' }).click();
    await expect(request(page)).toHaveCount(0);
    await objectOn(page, 'Note, Straw: Repair corner').focus();
    await page.keyboard.press('c');
    await expect(page.getByRole('textbox', { name: /comment/i })).toHaveValue('Who has the key?');
  });
}

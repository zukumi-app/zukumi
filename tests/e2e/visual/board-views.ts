import { expect, type BrowserContext, type Page } from '@playwright/test';
import { clickObject, showBoard, writeNotes, writingField } from '../board-page.ts';
import { speak } from '../language.ts';
import { preferences } from '../mock-api.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard } from '../real-server.ts';
import type { Look } from './picture.ts';
import { messageIn } from '../answers.ts';

export const boardViews = {
  'board-empty': async (page) => {
    await expect(writingField(page)).toBeFocused();
  },
  'board-writing': async (page) => {
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Bring a ladder');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Who has the keys to the yard?');
  },
  'board-selected': async (page) => {
    await writeNotes(page, 'Bring a ladder', 'Who has the keys to the yard?');
    await clickObject(page, 'Note, Straw: Bring a ladder');
    await page.getByRole('button', { name: 'Mint' }).click();
    // Otherwise the name of the colour appears after a moment.
    await page.mouse.move(100, 500);
  },
  'board-tool': async (page) => {
    await writeNotes(page, 'Bring a ladder');
    await page.getByRole('button', { name: 'Shape', exact: true }).click();
  },
} satisfies Readonly<Record<string, (page: Page) => Promise<void>>>;

/** Keeps the page from learning about notifications, which it asks for and is told of by the board. */
async function readEverything(page: Page): Promise<void> {
  await page.route('**/api/me/notifications/unread', (route) =>
    route.fulfill({ json: { unread: 0 } }),
  );
  await page.routeWebSocket('**/live', (socket) => {
    socket.connectToServer().onMessage((data) => {
      const message = messageIn(data);
      // The page waits for this message before it loads the comments.
      const isCount = message['type'] === 'notified';
      socket.send(isCount ? JSON.stringify({ ...message, unread: 0 }) : data);
    });
  });
}

/**
 * Shows a new board as this person with this look would see it, with the choices of a new account and
 * nothing unread. Other tests change both for the same person.
 */
export async function openBoardView(
  person: BrowserContext,
  baseURL: string | undefined,
  name: keyof typeof boardViews,
  { colorScheme, width, height, language }: Look,
): Promise<Page> {
  const board = await createBoard(person, baseURL, 'Winter party in the yard');
  const page = await person.newPage();
  await ownPreferences(page, preferences);
  await readEverything(page);
  await showBoard(page, board);
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme });
  await boardViews[name](page);
  if (language !== undefined) await speak(page, language);
  return page;
}

import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard } from '../real-server.ts';

type SignIn = (person: 'mira' | 'aylin' | 'emil') => Promise<BrowserContext>;

export const voteBar = (page: Page): Locator =>
  page.getByRole('region', { name: 'Vote', exact: true });

export const buttons = (page: Page): Locator => page.getByRole('toolbar', { name: 'Vote' });

export const announced = (page: Page, text: string): Locator =>
  page.locator('[aria-live]').filter({ hasText: text });

/** How much of the area each of the others shares with it, in square pixels. */
export async function coveredBy(area: Locator, others: readonly Locator[]): Promise<number[]> {
  const [own, ...boxes] = await Promise.all([area, ...others].map((one) => one.boundingBox()));
  return boxes.map((box) => {
    if (own === undefined || own === null || box === null)
      throw new Error('All of them are on the page');
    const width = Math.min(own.x + own.width, box.x + box.width) - Math.max(own.x, box.x);
    const height = Math.min(own.y + own.height, box.y + box.height) - Math.max(own.y, box.y);
    return Math.max(0, width) * Math.max(0, height);
  });
}

/** Starts over HTTP, for tests about what follows. */
export async function startVote(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
  changes: object = {},
): Promise<void> {
  const response = await context.request.post(`/api/boards/${board}/votes`, {
    data: {
      question: 'What comes first?',
      perPerson: 3,
      perObject: 1,
      guestsMayVote: false,
      frame: null,
      durationMs: null,
      endsAt: null,
      ...changes,
    },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(201);
}

/** Two people on a board with two notes. */
export async function openTogether(
  signIn: SignIn,
  baseURL: string | undefined,
): Promise<{ mira: BrowserContext; board: string; host: Page; other: Page }> {
  const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
  const board = await createBoard(mira, baseURL, 'Decide', aylin);
  const host = await openBoardPage(mira, board);
  await writeNotes(host, 'Soup', 'Punch');
  const other = await openBoardPage(aylin, board);
  await expect(objectOn(other, 'Note, Straw: Punch')).toBeVisible();
  return { mira, board, host, other };
}

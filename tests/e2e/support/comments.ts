import { expect, type BrowserContext, type Page, type Locator } from '@playwright/test';
import { centerOf, objectOn, writeNotes } from '../board-page.ts';

export const commentTool = (page: Page): Locator =>
  page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Comment' });

export const card = (page: Page): Locator =>
  page.getByRole('dialog', { name: /comment|Resolved/i });

export const pins = (page: Page): Locator => page.locator('[data-pin]').filter({ visible: true });

export const list = (page: Page): Locator => page.getByRole('complementary', { name: 'Comments' });

export const listButton = (page: Page): Locator =>
  page.getByRole('banner').getByRole('button', { name: /^Comments/ });

/** A board with one note, on which Mira has written a comment. */
export async function commentOnNote(page: Page, text: string): Promise<void> {
  await writeNotes(page, 'Repair corner');
  await commentTool(page).click();
  const { x, y } = await centerOf(objectOn(page, /Repair corner/));
  await page.mouse.click(x, y);
  await page.keyboard.type(text);
  await card(page).getByRole('button', { name: 'Send' }).click();
  await expect(card(page).getByRole('log')).toContainText(text);
}

/** Starts a comment over HTTP, for tests about what follows. */
export async function putComment(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
  body: object[],
): Promise<string> {
  const id = crypto.randomUUID();
  const response = await context.request.post(`/api/boards/${board}/comments`, {
    data: {
      id,
      comment: crypto.randomUUID(),
      anchor: { type: 'point', at: { x: -150, y: -150 } },
      body,
    },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.ok()).toBe(true);
  return id;
}

export const words = (text: string): { type: 'text'; text: string } => ({ type: 'text', text });

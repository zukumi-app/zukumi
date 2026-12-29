import { expect, type BrowserContext, type Page } from '@playwright/test';
import { isRecord, isText } from '../../../scripts/json.ts';
import { answerOf } from '../answers.ts';
import { openPage } from '../real-server.ts';

export interface Link {
  readonly id: string;
  readonly path: string;
}

/** Gives access to a board without an account. */
export async function createLink(
  owner: BrowserContext,
  baseURL: string | undefined,
  board: string,
  right: 'view' | 'edit' = 'edit',
): Promise<Link> {
  const response = await owner.request.post(`/api/boards/${board}/links`, {
    data: { right, expiresAt: new Date(Date.now() + 86_400_000).toISOString() },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(201);
  const { link, token } = await answerOf(response, isRecord);
  if (!isRecord(link) || !isText(link['id']) || !isText(token)) throw new Error('There is no link');
  return { id: link['id'], path: `/join#${token}` };
}

/** Comes in the way a guest does: with the link and a name. */
export async function join(
  guest: BrowserContext,
  link: Pick<Link, 'path'>,
  toolbar: 'Tools' | 'View' = 'Tools',
): Promise<Page> {
  const page = await openPage(guest, link.path);
  await page.getByLabel('What is your name?').fill('Pia Lindgren');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('toolbar', { name: toolbar })).toBeVisible({ timeout: 15_000 });
  return page;
}

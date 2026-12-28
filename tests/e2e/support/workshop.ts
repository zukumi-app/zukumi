import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

export const strip = (page: Page): Locator => page.getByRole('region', { name: 'Workshop' });

export const menuButton = (page: Page): Locator =>
  page.getByRole('button', { name: 'Workshop', exact: true });

export const announced = (page: Page, text: string): Locator =>
  page.locator('[aria-live]').filter({ hasText: text });

/** Sets the workshop up over HTTP, for tests about what follows. */
export async function put(
  context: BrowserContext,
  { baseURL, board }: { readonly baseURL: string | undefined; readonly board: string },
  path: string,
  data: object,
): Promise<void> {
  const response = await context.request.put(`/api/boards/${board}/workshop/${path}`, {
    data,
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(200);
}

export async function patch(
  context: BrowserContext,
  baseURL: string | undefined,
  board: string,
  data: object,
): Promise<void> {
  const response = await context.request.patch(`/api/boards/${board}/workshop`, {
    data,
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(200);
}

export async function boxOf(
  element: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await element.boundingBox();
  if (box === null) throw new Error('It is not on the page');
  return box;
}

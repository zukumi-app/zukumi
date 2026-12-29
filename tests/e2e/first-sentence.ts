import type { Locator, Page } from '@playwright/test';

/** Where somebody writes on an overview without boards. */
export const firstNote = (page: Page, name = 'What is on your mind?'): Locator =>
  page.getByRole('textbox', { name });

/** The people of the tests have boards. For this page they look like somebody new. */
export async function hideBoards(page: Page): Promise<void> {
  await page.route(/\/api\/boards\?/, (route) =>
    route.fulfill({ json: { items: [], next: null } }),
  );
}

/** Holds requests back until the test lets them go. */
export async function hold(page: Page, address: string | RegExp): Promise<() => void> {
  const { promise: isWanted, resolve } = Promise.withResolvers<undefined>();
  await page.route(address, async (route) => {
    await isWanted;
    await route.fallback();
  });
  return () => {
    resolve(undefined);
  };
}

export const boardIn = (page: Page): string => new URL(page.url()).pathname.split('/').at(-1) ?? '';

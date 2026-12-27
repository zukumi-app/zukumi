import type { BrowserContext, Locator, Page } from '@playwright/test';

/** The full field for writing arrives only once the test lets it. */
export async function holdFieldBack(context: BrowserContext): Promise<() => void> {
  let release = (): void => undefined;
  const isReleased = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes('ProseMirror')) await isReleased;
    await route.fulfill({ response, body });
  });
  return release;
}

export const plainField = (page: Page): Locator => page.locator('textarea.writing-field');
export const fullField = (page: Page): Locator =>
  page.locator('.writing-field[contenteditable="true"]');

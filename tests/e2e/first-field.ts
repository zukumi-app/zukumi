import type { BrowserContext, Locator, Page } from '@playwright/test';

/** The full field for writing arrives only once the test lets it. */
export async function holdFieldBack(context: BrowserContext): Promise<() => void> {
  return (await holdCodeBack(context, 'ProseMirror')).release;
}

/** Code with this text in it arrives only once the test lets it. */
export async function holdCodeBack(
  context: BrowserContext,
  mark: string,
): Promise<{ isWanted: Promise<unknown>; release: () => void }> {
  const wanted = Promise.withResolvers<undefined>();
  const released = Promise.withResolvers<undefined>();
  await context.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes(mark)) {
      wanted.resolve(undefined);
      await released.promise;
    }
    await route.fulfill({ response, body });
  });
  return {
    isWanted: wanted.promise,
    release: () => {
      released.resolve(undefined);
    },
  };
}

export const plainField = (page: Page): Locator => page.locator('textarea.writing-field');
export const fullField = (page: Page): Locator =>
  page.locator('.writing-field[contenteditable="true"]');

/** What is on the board arrives only once the test lets it. */
export async function holdBoardBack(page: Page): Promise<() => void> {
  const { promise: isWanted, resolve } = Promise.withResolvers<undefined>();
  await page.route('**/document', async (route) => {
    await isWanted;
    await route.continue();
  });
  return () => {
    resolve(undefined);
  };
}

/** Pastes more than a text can hold into a plain field that has some text already. */
export async function pasteTooMuch(field: Locator): Promise<void> {
  await field.evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'a'.repeat(10_000));
    const event = new Event('paste', { bubbles: true, cancelable: true });
    // Firefox drops the data of a constructed clipboard event.
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    element.dispatchEvent(event);
  });
}

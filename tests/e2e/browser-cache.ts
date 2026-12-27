import type { BrowserContext, Page } from '@playwright/test';

/**
 * Collects the answers that make the browser clear its storage. With a large cache that takes seconds, and
 * every request of the page waits meanwhile, whatever it is for.
 */
export function clearingAnswers(context: BrowserContext): readonly string[] {
  const found: string[] = [];
  context.on('response', (response) => {
    if ('clear-site-data' in response.headers()) found.push(new URL(response.url()).pathname);
  });
  return found;
}

/** Puts an invented picture on a board and looks at it once. Fails if it does not arrive. */
export function lookAtPicture(page: Page, board: string): Promise<string> {
  return page.evaluate(async (id) => {
    const address = `/api/boards/${id}/media/${crypto.randomUUID()}`;
    const canvas = new OffscreenCanvas(30, 20);
    canvas.getContext('2d')?.fillRect(0, 0, 30, 20);
    const body = await canvas.convertToBlob();
    const stored = await fetch(address, { method: 'PUT', body });
    if (stored.status !== 201) throw new Error(`Not stored: ${String(stored.status)}`);
    const answer = await fetch(address);
    const { type, size } = await answer.blob();
    if (answer.status !== 200 || type !== 'image/png' || size === 0) {
      throw new Error(`No picture: ${String(answer.status)} ${type}`);
    }
    return address;
  }, board);
}

/** Whether the browser has stored an answer, without asking the server. */
export function isStored(page: Page, address: string): Promise<boolean> {
  return page.evaluate(
    (path) =>
      fetch(path, { cache: 'only-if-cached', mode: 'same-origin' }).then(
        ({ ok }) => ok,
        () => false,
      ),
    address,
  );
}

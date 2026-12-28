import { expect, type BrowserContext, type Page } from '@playwright/test';
import { openBoardPage } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const longWait = { timeout: 20_000 };
/** A little more than the last minute, so that it begins soon after the start. */
const durationMs = 63_000;

/** Collects from now on what the page says to screen readers about the time. */
async function listen(page: Page): Promise<string[]> {
  const said: string[] = [];
  await page.exposeFunction('hear', (text: string) => said.push(text));
  await page.evaluate(() => {
    const region = document.querySelector('p[aria-live="polite"]');
    if (region === null) throw new Error('There is no live region');
    new MutationObserver(() => {
      if (region.textContent !== '') hear(region.textContent);
    }).observe(region, { childList: true, characterData: true, subtree: true });
  });
  return said;
}

async function ask(
  context: BrowserContext,
  path: string,
  {
    baseURL,
    method,
    data,
  }: {
    readonly baseURL: string | undefined;
    readonly method: 'PATCH' | 'POST' | 'PUT';
    readonly data: unknown;
  },
): Promise<void> {
  const headers = { origin: baseURL ?? '' };
  const response = await context.request.fetch(path, { method, data, headers });
  expect(response.ok()).toBe(true);
}

if (needsServer) {
  test('BAR-05 AK3: with a timer should say its start, the last minute and the end once each', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Timer aloud', jonas);
    const leading = await openBoardPage(mira, board);
    const page = await openBoardPage(jonas, board);
    const said = await listen(page);
    // Time that runs before the strip has loaded counts as past, which nobody hears about.
    await ask(mira, `/api/boards/${board}/workshop`, {
      baseURL,
      method: 'PATCH',
      data: { brief: 'Collect ideas' },
    });
    await expect(page.getByRole('region', { name: 'Workshop' })).toContainText('Collect ideas');

    await ask(mira, `/api/boards/${board}/workshop/timer`, {
      baseURL,
      method: 'PUT',
      data: { durationMs },
    });
    await expect.poll(() => said, longWait).toContain('One minute left.');
    await leading
      .getByRole('region', { name: 'Workshop' })
      .getByRole('button', { name: 'End', exact: true })
      .click();

    await expect
      .poll(() => said, longWait)
      .toEqual([
        expect.stringMatching(/^Time is running: 1 minute and \d seconds\.$/),
        'One minute left.',
        'Time is up.',
      ]);
  });

  test('BAR-05 AK3: with a round should say its start, the last minute and the end once each', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Round aloud', jonas);
    const leading = await openBoardPage(mira, board);
    const said = await listen(await openBoardPage(jonas, board));

    await ask(mira, `/api/boards/${board}/rounds`, {
      baseURL,
      method: 'POST',
      data: {
        center: { x: 0, y: 0 },
        area: { type: 'board' },
        durationMs,
        names: 'shown',
        others: 'sheets',
        look: null,
      },
    });
    await expect.poll(() => said, longWait).toContain('One minute left.');
    await leading
      .getByRole('region', { name: 'Workshop' })
      .getByRole('button', { name: 'Reveal', exact: true })
      .click();

    await expect
      .poll(() => said, longWait)
      .toEqual([
        'Incognito starts in five seconds.',
        'Incognito has begun. Until the reveal, Zukumi shows your notes only to you.',
        'One minute left.',
        'Reveal in five seconds. You can finish your sentence.',
        'All notes are visible now.',
      ]);
  });
}

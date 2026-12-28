import type { BrowserContext, Page } from '@playwright/test';
import { answerOf } from './answers.ts';
import { isRecord } from '../../scripts/json.ts';

/** Lets the session end in five minutes for the page, while the server keeps it. */
export async function endSoon(pages: Page | BrowserContext): Promise<void> {
  await pages.route('**/api/me', async (route) => {
    const response = await route.fetch();
    // Before joining, there is no session yet.
    if (!response.ok()) {
      await route.fulfill({ response });
      return;
    }
    const me = await answerOf(response, isRecord);
    const sessionExpiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
    await route.fulfill({ response, json: { ...me, sessionExpiresAt } });
  });
}

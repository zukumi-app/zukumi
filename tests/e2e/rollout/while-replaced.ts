import type { Page } from '@playwright/test';
import type { Gap } from './next-version.ts';

/**
 * Firefox says so about a file that a page asks for in the moment in which no server is there, because
 * the proxy answers with a page of its own.
 */
export const whileReplaced: { readonly expected: [RegExp[], { scope: 'test' }] } = {
  expected: [
    [
      /Loading module from “\S+\/_nuxt\/\S+” was blocked because of a disallowed MIME type \(“text\/html”\)/,
    ],
    { scope: 'test' },
  ],
};

interface Refusal {
  readonly text: string;
  readonly time: number;
}

/** Collects how often the proxy has refused the connection of this board because it had no server. */
export function watchRefusals(page: Page, board: string): readonly Refusal[] {
  const refusals: Refusal[] = [];
  const live = new URL(`/api/boards/${board}/live`, page.url());
  live.protocol = 'ws:';
  const refused = `WebSocket connection to '${live.href}' failed: Error during WebSocket handshake: Unexpected response code: 503`;
  page.on('console', (message) => {
    const text = message.text();
    if (text === refused) refusals.push({ text, time: message.timestamp() });
  });
  return refusals;
}

/** Takes away the reports about refusals while there was no server. At any other time they count. */
export function forgetRefusals(
  findings: string[],
  refusals: readonly Refusal[],
  gaps: readonly Gap[],
): void {
  for (const { text, time } of refusals) {
    if (gaps.some(({ from, to }) => from <= time && time <= to))
      findings.splice(findings.indexOf(text), 1);
  }
}

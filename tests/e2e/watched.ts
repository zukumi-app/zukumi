import { expect, type BrowserContext } from '@playwright/test';
import { test as counting, type CountingTest } from './coverage.ts';

export interface WatchFixtures {
  /** Warnings that a single test causes on purpose. An error that nobody caught always counts. */
  readonly expected: readonly RegExp[];
  /** Warnings that say nothing about the pages of a whole suite. */
  readonly harmless: readonly RegExp[];
  readonly watched: Watched;
}

interface Watched {
  /** What the browser has reported so far. The test fails if anything is left at its end. */
  readonly findings: string[];
  /** Only for a window that a test opens past the shared browser. All others are watched already. */
  readonly watch: (context: BrowserContext) => void;
}

// Tests answer with failures on purpose.
const failedRequest = /^Failed to load resource/;

/** The browser only says that it reports the rest of the new sizes one frame later. */
export const laterSizes = /^ResizeObserver loop completed with undelivered notifications\.$/;

/** Firefox warns when the test tool itself measures a loading page. The same from a file of the app counts. */
const isMeasuredByTool = (text: string): boolean =>
  /Layout was forced before the page was fully loaded.*\{file: "(chrome:\/\/juggler\/|debugger eval code")/s.test(
    text,
  );

/** Fails a test on warnings and errors in any window it opens, whichever way it signs in. */
export function watching(base: CountingTest): CountingTest<WatchFixtures> {
  return base.extend<WatchFixtures>({
    expected: [[], { option: true }],
    harmless: [[], { option: true }],
    watched: [
      async ({ browser, browserName, expected, harmless }, use) => {
        const findings: string[] = [];
        const accepted = [failedRequest, ...harmless, ...expected];
        const watch = (context: BrowserContext): void => {
          context.on('weberror', (error) => {
            const { message } = error.error();
            const isLaterSizes = harmless.includes(laterSizes) && laterSizes.test(message);
            if (!isLaterSizes) findings.push(message);
          });
          context.on('console', (message) => {
            const text = message.text();
            if (!['error', 'warning'].includes(message.type())) return;
            if (browserName === 'firefox' && isMeasuredByTool(text)) return;
            if (!accepted.some((pattern) => pattern.test(text))) findings.push(text);
          });
        };
        const newContext = browser.newContext.bind(browser);
        browser.newContext = async (options) => {
          const context = await newContext(options);
          watch(context);
          return context;
        };
        await use({ findings, watch });
        browser.newContext = newContext;
        expect(findings).toEqual([]);
      },
      { auto: true },
    ],
  });
}

export const test = watching(counting);

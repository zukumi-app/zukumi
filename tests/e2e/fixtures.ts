import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { test as base } from './coverage.ts';
import { MockApi } from './mock-api.ts';
import { isMeasuredByTool } from './real-server.ts';

interface Fixtures {
  /** Page that fails the test on errors, violations of the content policy and foreign requests. */
  readonly quietPage: Page;
  /** Invented answers in place of the server, for states that are hard to reach with a real one. */
  readonly api: MockApi;
}

export const test = base.extend<Fixtures>({
  quietPage: async ({ page, browserName, baseURL }, use) => {
    const findings: string[] = [];
    page.on('console', (message) => {
      const text = message.text();
      // Tests answer with failures on purpose. Files of the app are checked below.
      if (text.startsWith('Failed to load resource')) return;
      if (browserName === 'firefox' && isMeasuredByTool(text)) return;
      if (['error', 'warning'].includes(message.type())) findings.push(text);
    });
    page.on('pageerror', (error) => findings.push(error.message));
    // Some violations are caught by the code that causes them and never reach the console.
    await page.exposeFunction('reportViolation', (directive: string) => findings.push(directive));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', ({ violatedDirective, blockedURI }) => {
        const { reportViolation } = globalThis as unknown as {
          reportViolation: (text: string) => void;
        };
        reportViolation(`policy ${violatedDirective} ${blockedURI}`);
      });
    });
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (/^(http|ws)/.test(url.protocol) && url.origin !== baseURL) findings.push(url.origin);
    });
    page.on('response', (response) => {
      const isFile = new URL(response.url()).pathname.startsWith('/_nuxt/');
      if (isFile && !response.ok()) findings.push(`missing ${response.url()}`);
    });
    await use(page);
    expect(findings).toEqual([]);
  },
  api: async ({ quietPage }, use) => {
    await use(await new MockApi(quietPage).start());
  },
});

/**
 * Menus and tooltips lie outside of the landmarks of the page, as the patterns of the W3C have it.
 * Only for them `hasOverlay` leaves out the recommendation that everything lies within a landmark.
 */
export async function expectAccessible(page: Page, hasOverlay = false): Promise<void> {
  // A moving element has mixed colours for a moment.
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations().map(({ finished }) => finished)),
  );
  const { violations } = await new AxeBuilder({ page })
    .disableRules(hasOverlay ? ['region'] : [])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
}

export async function overflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

export async function selectOption(
  page: Page,
  field: string | RegExp,
  option: string,
): Promise<void> {
  await page.getByRole('combobox', { name: field }).click();
  await page.getByRole('option', { name: option }).click();
  await expect(page.getByRole('option')).toHaveCount(0);
}

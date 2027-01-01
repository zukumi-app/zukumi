import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { MockApi } from './mock-api.ts';
import { test as base } from './watched.ts';

interface Fixtures {
  /** Whether the test opens the settings for experts, which ask the browser for a graphics card. */
  readonly asksForCard: boolean;
  /** Whether somebody has chosen the scheme of the device here. Otherwise the pages are light. */
  readonly followsDevice: boolean;
  /** Page that also fails the test on violations of the content policy and foreign requests. */
  readonly quietPage: Page;
  /** Invented answers in place of the server, for states that are hard to reach with a real one. */
  readonly api: MockApi;
}

/** Firefox itself says so when a file of the app asks for a graphics card that it does not offer. */
const noCard =
  /^\[JavaScript Warning: "WebGPU is disabled\. Search for `WEBGPU` in `about:support` for details" \{file: "[^"]*\/_nuxt\/[^"]*" line: \d+\}\]$/;

export const test = base.extend<Fixtures>({
  asksForCard: [false, { option: true }],
  followsDevice: [true, { option: true }],
  page: async ({ page, followsDevice }, use) => {
    if (followsDevice) {
      await page.addInitScript(() => {
        if (localStorage.getItem('zukumi-scheme') === null) {
          localStorage.setItem('zukumi-scheme', 'system');
        }
      });
    }
    await use(page);
  },
  harmless: async ({ browserName, asksForCard }, use) => {
    await use(browserName === 'firefox' && asksForCard ? [noCard] : []);
  },
  quietPage: async ({ page, baseURL, watched: { findings } }, use) => {
    // Some violations are caught by the code that causes them and never reach the console.
    await page.exposeFunction('reportViolation', (directive: string) => findings.push(directive));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', ({ violatedDirective, blockedURI }) => {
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

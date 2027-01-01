import { expect, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { MockApi } from '../mock-api.ts';

interface Loss {
  /** How often the page has asked for its first texts. */
  readonly asked: () => number;
  /** Addresses of the files that the test has lost or that the new start of the page has stopped. */
  readonly stopped: ReadonlySet<string>;
}

/** Loses the first texts of the page as often as given. */
async function loseStartTexts(page: Page, times: number): Promise<Loss> {
  let count = 0;
  const stopped = new Set<string>();
  page.on('requestfailed', (request) => {
    // What Firefox says when a page is left. A file that fails for another reason still counts.
    if (request.failure()?.errorText === 'NS_BINDING_ABORTED') stopped.add(request.url());
  });
  await page.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    const isStartTable = (await response.text()).includes('Good morning, ');
    if (isStartTable) count += 1;
    if (!isStartTable || count > times) return route.fulfill({ response });
    stopped.add(route.request().url());
    return route.abort();
  });
  return { asked: () => count, stopped };
}

/** Firefox reports every module that it did not get. Takes away the reports about the given files only. */
function forgetStopped(findings: string[], stopped: ReadonlySet<string>): void {
  const isStopped = (text: string): boolean => {
    const [, address] = /Loading failed for the module with source “([^”]+)”/.exec(text) ?? [];
    return address !== undefined && stopped.has(address);
  };
  findings.push(...findings.splice(0).filter((text) => !isStopped(text)));
}

/** The page reports every text that it lacks. Takes these reports away and allows no others. */
function expectOnlyMissingTexts(findings: string[]): void {
  const reported = findings.splice(0);
  expect(reported).toContain('There is no text for app.name in en');
  expect(reported.filter((text) => !/^There is no text for \S+ in en$/.test(text))).toEqual([]);
}

test.describe('starting again', () => {
  // Firefox may say so about a page that loads itself again before anybody has touched it.
  test.use({
    expected: [[/“[^”]+” has been classified as a bounce tracker\./], { scope: 'test' }],
  });

  test('SPR-01: with the first texts lost on the way should start again and show them', async ({
    page,
    watched,
  }) => {
    await new MockApi(page).signedOut().start();
    const { asked, stopped } = await loseStartTexts(page, 1);

    await page.goto('/sign-in');

    await expect(page.getByRole('link', { name: 'Read the privacy notice' })).toBeVisible();
    expect(asked()).toBe(2);
    forgetStopped(watched.findings, stopped);
  });

  test('SPR-01: with the first texts lost for good should not start again and again', async ({
    page,
    watched,
  }) => {
    await new MockApi(page).signedOut().start();
    const { asked, stopped } = await loseStartTexts(page, Number.POSITIVE_INFINITY);

    await page.goto('/sign-in');

    await expect(page.getByRole('heading', { name: 'Who would you like to be?' })).toBeVisible();
    expect(asked()).toBe(2);
    forgetStopped(watched.findings, stopped);
    expectOnlyMissingTexts(watched.findings);
  });
});

test('SPR-01: with somebody leaving while the first texts load should not hold them back', async ({
  page,
  watched,
}) => {
  await new MockApi(page).signedOut().start();
  const [asked, left] = [Promise.withResolvers<null>(), Promise.withResolvers<null>()];
  const lost = new Set<string>();
  let count = 0;
  await page.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    if (!(await response.text()).includes('Good morning, ')) return route.fulfill({ response });
    count += 1;
    lost.add(route.request().url());
    asked.resolve(null);
    await left.promise;
    return route.abort();
  });

  await page.goto('/sign-in', { waitUntil: 'commit' });
  await asked.promise;
  await page.evaluate(() => dispatchEvent(new Event('beforeunload')));
  left.resolve(null);

  await expect(page.getByRole('heading', { name: 'Who would you like to be?' })).toBeVisible();
  expect(count).toBe(1);
  forgetStopped(watched.findings, lost);
  expectOnlyMissingTexts(watched.findings);
});

import { expect, type Page } from '@playwright/test';
import { test as mocked } from '../fixtures.ts';
import { testWithModule } from '../module-page.ts';
import { openPage, test } from '../real-server.ts';

const withModule = testWithModule('app/media/browser-codec.ts');

const warn = (page: Page, text: string): Promise<void> =>
  page.evaluate(`console.warn(${JSON.stringify(text)})`);

/** Throws where nobody catches it, and waits until the browser has reported it. */
async function throwIn(page: Page, text: string): Promise<void> {
  const reported = page.waitForEvent('pageerror');
  await page.evaluate((words) => {
    setTimeout(() => {
      throw new Error(words);
    });
  }, text);
  await reported;
}

test('with a warning about a connection should report it', async ({ signIn, watched }) => {
  const page = await openPage(await signIn('mira'), '/');

  await warn(page, 'WebSocket reconnect loop');

  expect(watched.findings.splice(0)).toEqual(['WebSocket reconnect loop']);
});

test('with an error that sounds like a harmless warning should report it', async ({
  openBrowser,
  watched,
}) => {
  const page = await openPage(await openBrowser(), '/');

  await throwIn(page, 'WebGL: context lost');

  expect(watched.findings.splice(0)).toEqual(['WebGL: context lost']);
});

test('with a warning in the window of a phone should report it', async ({
  browser,
  baseURL,
  signIn,
  watched,
}) => {
  const mira = await signIn('mira');
  const phone = await browser.newContext({
    baseURL: baseURL ?? '',
    hasTouch: true,
    storageState: await mira.storageState(),
    viewport: { width: 390, height: 844 },
  });

  await warn(await openPage(phone, '/'), 'only on the phone');
  await phone.close();

  expect(watched.findings.splice(0)).toEqual(['only on the phone']);
});

mocked('with a warning in a second tab should report it', async ({ context, watched }) => {
  await context.newPage();

  await warn(await context.newPage(), 'only in the second tab');

  expect(watched.findings.splice(0)).toEqual(['only in the second tab']);
});

withModule(
  'with a warning of a single module should report it',
  async ({ openPage: open, watched }) => {
    await warn(await open(), 'only in the module');

    expect(watched.findings.splice(0)).toEqual(['only in the module']);
  },
);

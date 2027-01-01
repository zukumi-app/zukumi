import { expect, type BrowserContext, type Page } from '@playwright/test';
import type { PluginName } from '../../packages/model/src/plugins.ts';
import { isRecord, isText } from '../../scripts/json.ts';
import { answerOf, numberIn, textIn } from './answers.ts';
import { hasDemoLinks } from './stack.ts';
import { laterSizes, test as base } from './watched.ts';

export type DemoKey = 'mira' | 'jonas' | 'aylin' | 'lotte' | 'emil';

interface RealServerFixtures {
  /** A browser of its own without anybody signed in. Closes with the test. */
  readonly openBrowser: (locale?: string) => Promise<BrowserContext>;
  /** The same with a demo person signed in. */
  readonly signIn: (person: DemoKey, locale?: string) => Promise<BrowserContext>;
}

/** Firefox says no more than this about a connection that the server refuses. */
export const refusedInFirefox = /can.t establish a connection to the server at \S+\/live\./;

const harmless = [
  // A page that is left or loaded again while it still connects. The app also gives up slow connections
  // this way, which only a test that waits for the board notices.
  /^WebSocket connection to '\S+\/live' failed: WebSocket is closed before the connection is established\.$/,
  /The connection to \S+\/live was interrupted while the page was loading\./,
  // Pages that test a single module do not start the app.
  /was preloaded/,
  laterSizes,
  // Busy machines take the graphics away for a moment. The board draws itself again.
  /WebGL: context lost/,
  // Firefox also says so about parts for later that a reload has stopped.
  /Loading failed for the module/,
];

/** Firefox says so about every page that converts a stream, even if nothing is changed on the way. */
export const harmlessInFirefox =
  /The execution of microtasks on this page was reordered to avoid unsafe execution\./;

/**
 * Tests that run at the same time act as different people of the same name, each in an organization of
 * their own. The first ones are the people everybody knows. A stack for people has no others.
 */
function numberOfPeople(place: number): string {
  return place === 0 || hasDemoLinks ? '' : `-${String(place)}`;
}

/** Lets the page itself sign in as those people as well. */
function signInWithNumber(suffix: string): void {
  const send = window.fetch.bind(window);
  window.fetch = (address, options) => {
    if (address !== '/auth/demo' || typeof options?.body !== 'string')
      return send(address, options);
    const body = options.body.replace(/"person":"\w+/, (person) => person + suffix);
    return send(address, { ...options, body });
  };
}

const languageOf = (locale: string): string => locale.replace(/-.*/, '');

export const test = base.extend<RealServerFixtures>({
  harmless: async ({ browserName }, use) => {
    await use(browserName === 'firefox' ? [...harmless, harmlessInFirefox] : harmless);
  },
  openBrowser: async ({ browser, baseURL }, use, { parallelIndex }) => {
    const contexts: BrowserContext[] = [];
    await use(async (locale = 'en-GB') => {
      const context = await browser.newContext({ baseURL: baseURL ?? '', locale });
      // Nobody asks the browser for its language, so the device has to remember it.
      const value = languageOf(locale);
      await context.addCookies([{ name: 'zukumi-language', value, url: baseURL ?? '' }]);
      contexts.push(context);
      const suffix = numberOfPeople(parallelIndex);
      if (suffix !== '') await context.addInitScript(signInWithNumber, suffix);
      return context;
    });
    await Promise.all(
      contexts.map(async (context) => {
        // A test may end while the page still loads parts for later.
        const routed = [...context.pages(), context];
        await Promise.all(routed.map((one) => one.unrouteAll({ behavior: 'ignoreErrors' })));
        await context.close();
      }),
    );
  },
  signIn: async ({ openBrowser, baseURL }, use, { parallelIndex }) => {
    await use(async (person, locale = 'en-GB') => {
      const context = await openBrowser(locale);
      const response = await context.request.post('/auth/demo', {
        data: { person: person + numberOfPeople(parallelIndex) },
        headers: { origin: baseURL ?? '' },
      });
      expect(response.status(), 'There are people for 16 workers').toBe(200);
      // The same people return in every test. They follow the device, so that a test can choose the scheme.
      const data = {
        language: languageOf(locale),
        colorScheme: 'system',
        settingsHintShown: true,
      };
      const saved = await context.request.patch('/api/me/preferences', {
        data,
        headers: { origin: baseURL ?? '' },
      });
      expect(saved.ok()).toBe(true);
      return context;
    });
  },
});

export async function idOf(context: BrowserContext): Promise<string> {
  const { person } = await answerOf(await context.request.get('/api/me'), isRecord);
  if (!isRecord(person) || !isText(person['id'])) throw new Error('Nobody is signed in');
  return person['id'];
}

/** Creates a board and gives other people the right to edit it. */
export async function createBoard(
  owner: BrowserContext,
  baseURL: string | undefined,
  name: string,
  ...editors: BrowserContext[]
): Promise<string> {
  const headers = { origin: baseURL ?? '', 'idempotency-key': crypto.randomUUID() };
  const response = await owner.request.post('/api/boards', {
    data: { name, language: 'en' },
    headers,
  });
  expect(response.status()).toBe(201);
  const id = await textIn(response, 'id');
  for (const editor of editors)
    await giveRight(owner, { baseURL, board: id, person: await idOf(editor), right: 'edit' });
  return id;
}

/** Somebody with full access decides whether objects can be assigned there. */
export async function setAssigning(
  owner: BrowserContext,
  baseURL: string | undefined,
  board: string,
  allowsAssigning: boolean,
): Promise<void> {
  const version = await numberIn(await owner.request.get(`/api/boards/${board}`), 'version');
  const response = await owner.request.patch(`/api/boards/${board}`, {
    data: { allowsAssigning },
    headers: { origin: baseURL ?? '', 'if-match': `"${String(version)}"` },
  });
  expect(response.ok()).toBe(true);
}

/** For everybody in the organization of the owner, who are the same people in every test. */
export async function switchPlugin(
  owner: BrowserContext,
  baseURL: string | undefined,
  plugin: PluginName,
  isOn: boolean,
): Promise<void> {
  const version = await numberIn(await owner.request.get('/api/organization'), 'version');
  const response = await owner.request.patch('/api/organization', {
    data: { plugins: { [plugin]: isOn } },
    headers: { origin: baseURL ?? '', 'if-match': `"${String(version)}"` },
  });
  expect(response.ok()).toBe(true);
}

export async function giveRight(
  owner: BrowserContext,
  {
    baseURL,
    board,
    person,
    right,
  }: {
    readonly baseURL: string | undefined;
    readonly board: string;
    readonly person: string;
    readonly right: 'view' | 'comment' | 'edit' | 'full';
  },
): Promise<void> {
  const response = await owner.request.put(`/api/boards/${board}/access/${person}`, {
    data: { right },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(204);
}

export async function openPage(context: BrowserContext, path: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

import { expect, type BrowserContext, type Page } from '@playwright/test';
import { test as base } from './coverage.ts';
import { isRecord, isText } from '../../scripts/json.ts';
import { answerOf, numberIn, textIn } from './answers.ts';

export type DemoKey = 'mira' | 'jonas' | 'aylin' | 'lotte' | 'emil';

interface RealServerFixtures {
  /** Messages of the browser that the test causes on purpose. */
  readonly expected: readonly RegExp[];
  /** A browser of its own without anybody signed in. Closes with the test, which fails on its errors. */
  readonly openBrowser: (locale?: string) => Promise<BrowserContext>;
  /** The same with a demo person signed in. */
  readonly signIn: (person: DemoKey, locale?: string) => Promise<BrowserContext>;
}

const harmless = [
  // Tests cut connections and ask for forbidden things on purpose.
  /Failed to load resource/,
  /WebSocket/,
  // Firefox names only the address of such a connection.
  /connection to (the server at )?ws:\/\/\S+\/live/,
  // Pages that test a single module do not start the app.
  /was preloaded/,
  // The browser only says that it reports the rest of the new sizes one frame later.
  /ResizeObserver loop/,
  // Busy machines take the graphics away for a moment. The board draws itself again.
  /WebGL: context lost/,
  // Firefox also says so about parts for later that a reload has stopped.
  /Loading failed for the module/,
];

/** Firefox says so about every page that converts a stream, even if nothing is changed on the way. */
const harmlessInFirefox =
  'The execution of microtasks on this page was reordered to avoid unsafe execution.';

/** Firefox warns when the test tool itself measures a loading page. The same from a file of the app counts. */
export const isMeasuredByTool = (text: string): boolean =>
  /Layout was forced before the page was fully loaded.*\{file: "(chrome:\/\/juggler\/|debugger eval code")/s.test(
    text,
  );

export const test = base.extend<RealServerFixtures>({
  expected: [[], { option: true }],
  openBrowser: async ({ browser, browserName, baseURL, expected }, use) => {
    const contexts: BrowserContext[] = [];
    const findings: string[] = [];
    await use(async (locale = 'en-GB') => {
      const context = await browser.newContext({ baseURL: baseURL ?? '', locale });
      contexts.push(context);
      const report = (text: string) => {
        if (browserName === 'firefox' && text.includes(harmlessInFirefox)) return;
        if (browserName === 'firefox' && isMeasuredByTool(text)) return;
        if (![...harmless, ...expected].some((pattern) => pattern.test(text))) findings.push(text);
      };
      context.on('weberror', (error) => {
        report(error.error().message);
      });
      context.on('console', (message) => {
        if (['error', 'warning'].includes(message.type())) report(message.text());
      });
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
    expect(findings).toEqual([]);
  },
  signIn: async ({ openBrowser, baseURL }, use) => {
    await use(async (person, locale) => {
      const context = await openBrowser(locale);
      const response = await context.request.post('/auth/demo', {
        data: { person },
        headers: { origin: baseURL ?? '' },
      });
      expect(response.status()).toBe(200);
      // The people are the same in all tests, so nobody could say who sees the hint for new ones. An
      // older server does not know it.
      await context.request.patch('/api/me/preferences', {
        data: { settingsHintShown: true },
        headers: { origin: baseURL ?? '' },
      });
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

/** The same with people to be put in charge, which a new board does not offer. */
export async function createAssigningBoard(
  owner: BrowserContext,
  baseURL: string | undefined,
  name: string,
  ...editors: BrowserContext[]
): Promise<string> {
  const board = await createBoard(owner, baseURL, name, ...editors);
  const details = await owner.request.get(`/api/boards/${board}`);
  const version = await numberIn(details, 'version');
  const response = await owner.request.patch(`/api/boards/${board}`, {
    data: { allowsAssigning: true },
    headers: { origin: baseURL ?? '', 'if-match': `"${String(version)}"` },
  });
  expect(response.ok()).toBe(true);
  return board;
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
    readonly right: 'view' | 'comment' | 'edit';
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

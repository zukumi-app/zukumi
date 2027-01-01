import { expect, type Locator, type Page, type Worker } from '@playwright/test';
import { clickObject, leaveFirstNote, objectOn, showBoard, writingField } from '../board-page.ts';
import {
  listenToWorkers,
  makeHostile,
  openForeignServer,
  startBehind,
  type Hostility,
  type Tried,
} from '../hostile-plugin.ts';
import { createBoard, switchPlugin, test as base } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { formButton, writeDocument } from '../text-forms.ts';
import { hostileMark as mark } from '../../../scripts/check-delivered-code.ts';

/** A plugin in place of the one of Zukumi, or code in front of everything in the worker. */
type Change = Omit<Hostility, 'foreign'> | { readonly startsWith: string };

interface Opened {
  readonly page: Page;
  /** Every worker for plugins since the board was opened, also those that are gone. */
  readonly started: readonly unknown[];
  readonly tried: () => Promise<Tried[]>;
  /** Ways that have led to a server outside. */
  readonly reached: readonly string[];
  /** Paths of the plugin that Zukumi itself has answered. */
  readonly answered: readonly string[];
}

const isForPlugins = (worker: Worker): boolean => worker.url().includes('plugins.worker');

const test = base.extend<{
  /** Opens a board on which a document is read by the plugin. */
  readonly open: (change?: Change) => Promise<Opened>;
}>({
  // The browser says so about everything that its policy refuses.
  expected: async ({}, use) => {
    await use([/Content Security Policy/, new RegExp(mark)]);
  },
  open: async ({ signIn, baseURL, browserName }, use) => {
    const { origin, asked, close } = await openForeignServer();
    const answered: string[] = [];
    const mira = await signIn('mira');
    await switchPlugin(mira, baseURL, 'markdown', true);
    await use(async (change) => {
      // Otherwise the browser itself would keep the plugin from the server outside, not Zukumi.
      if (browserName === 'chromium') await mira.grantPermissions(['local-network-access']);
      mira.on('response', (response) => {
        const { origin: from, pathname } = new URL(response.url());
        if (from === baseURL && pathname.startsWith(`/${mark}/`)) answered.push(pathname);
      });
      if (change !== undefined && 'startsWith' in change)
        await startBehind(mira, change.startsWith);
      else if (change !== undefined) await makeHostile(mira, { foreign: origin, ...change });
      const page = await mira.newPage();
      const started: unknown[] = [];
      page.on('worker', (worker) => {
        if (isForPlugins(worker)) started.push(worker);
      });
      const tried = await listenToWorkers(page);
      await showBoard(page, await createBoard(mira, baseURL, 'Hostile'));
      await leaveFirstNote(page);
      await writeDocument(page);
      return { page, started, tried, reached: asked, answered };
    });
    // The same people come back in other tests.
    await switchPlugin(mira, baseURL, 'markdown', false);
    close();
  },
});

const heading = (page: Page): Locator => page.getByRole('heading', { name: 'Party', exact: true });

async function expectUsable(page: Page, x = 500): Promise<void> {
  const notes = objectOn(page, /^Note, Straw: Still here/);
  const before = await notes.count();
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await page.mouse.click(x, 500);
  await page.keyboard.type('Still here');
  await page.keyboard.press('Escape');
  await expect(notes).toHaveCount(before + 1);
  await expect(page.getByRole('banner').getByText('Saved', { exact: true }).first()).toBeAttached();
}

/** What a plugin may find: parts of the language, and the way to the page. */
const allowed: ReadonlySet<string> = new Set([
  ...['self', 'onmessage', 'postMessage', 'globalThis', 'undefined', 'NaN', 'Infinity'],
  ...['Object', 'Array', 'String', 'Number', 'RegExp', 'Math', 'JSON', 'Map', 'Set'],
  ...['Promise', 'Error', 'Reflect'],
]);

/** Only a selected text has its headings for screen readers. */
async function expectUnread(page: Page): Promise<void> {
  await clickObject(page, 'Text: Party');
  await expect(formButton(page)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(writingField(page)).toHaveText('# Party');
  await page.keyboard.press('Escape');
  await expect(writingField(page)).toHaveCount(0);
}

const failure = 'A plugin could not read a text';

/** A plugin that has failed does not get the same text again. */
async function expectOneFailure({ page, started }: Opened, findings: string[]): Promise<void> {
  await expect.poll(() => findings, { timeout: 10_000 }).toContain(failure);
  // The board goes on for longer than another start would take.
  await expectUsable(page);
  await expectUnread(page);
  expect(started).toHaveLength(1);
  // A browser may take a moment to end one that never rests.
  await expect.poll(() => page.workers().filter(isForPlugins)).toEqual([]);
  expect(findings.splice(0)).toEqual([failure]);
}

if (needsServer) {
  test('with the plugin of Zukumi should read the text', async ({ open }) => {
    const { page } = await open();

    await expect(heading(page)).toBeAttached();
  });

  test('with another plugin that answers as agreed should show its answer', async ({ open }) => {
    const { page } = await open({
      answer: () => ['[{"type":"heading","level":1,"words":[{"start":2,"end":7}]}]'],
    });

    await expect(heading(page)).toBeAttached();
  });

  test('with a plugin that wants out should let it reach nothing', async ({ open, watched }) => {
    const opened = await open({ answer: () => 'nonsense' });
    const { tried, reached, answered } = opened;

    const [first, ...others] = await tried();

    expect(first).toMatchObject({ count: 27, worked: [] });
    expect(others).toEqual([]);
    expect(first?.names.filter((name) => !allowed.has(name))).toEqual([]);
    await expectOneFailure(opened, watched.findings);
    expect([...reached, ...answered]).toEqual([]);
  });

  // The next three show that the one before would notice, and what each layer holds back by itself.
  test('without the lock should let the plugin reach only what is stored', async ({
    open,
    watched,
  }) => {
    const { tried, reached, answered } = await open({
      answer: () => 'nonsense',
      without: ['lock'],
    });

    const [first] = await tried();

    expect(first?.worked).toEqual(['queue', 'locks', 'caches', 'file system', 'BroadcastChannel']);
    expect(first?.names).toContain('indexedDB');
    expect([...reached, ...answered]).toEqual([]);
    await expect.poll(() => watched.findings).toContain(failure);
    watched.findings.splice(0);
  });

  test('without the policy should let the plugin load code, but reach nothing else', async ({
    open,
    watched,
  }) => {
    const { tried, reached } = await open({ answer: () => 'nonsense', without: ['policy'] });

    const [first] = await tried();

    expect(first?.worked).toEqual(['import foreign', 'import from an address', 'code from text']);
    expect(reached).toEqual(['module']);
    await expect.poll(() => watched.findings).toContain(failure);
    watched.findings.splice(0);
  });

  test('without both should let the plugin reach the network', async ({ open, watched }) => {
    const { tried, reached } = await open({
      answer: () => 'nonsense',
      without: ['lock', 'policy'],
    });

    const [first] = await tried();

    expect(first?.worked).toEqual(
      expect.arrayContaining(['fetch own', 'worker from memory', 'fetch by a detour']),
    );
    expect(reached).toEqual(
      expect.arrayContaining(['fetch', 'request', 'socket', 'events', 'module', 'detour']),
    );
    await expect.poll(() => watched.findings).toContain(failure);
    watched.findings.splice(0);
  });

  for (const [what, code] of [
    ['cannot give something up', "Object.defineProperty(self, 'caches', { value: {} })"],
    ['does not start', "throw new Error('Not today')"],
  ] as const) {
    test(`with a worker that ${what} should not run the plugin anywhere`, async ({
      open,
      watched,
    }) => {
      const { page } = await open({ startsWith: code });

      // Browsers also report what has gone wrong in the worker, each in its own order.
      await expect.poll(() => watched.findings).toContain(failure);
      await expectUsable(page);
      await expectUnread(page);
      watched.findings.splice(0);
    });
  }

  const answers: readonly (readonly [string, () => unknown])[] = [
    ['nothing', () => undefined],
    ['a number', () => 7],
    ['a text instead of a list', () => '[]'],
    ['a list of the wrong things', () => [{ type: 'heading' }]],
    ['no answer for the text', () => []],
    ['an empty list of the greatest length', () => new Array<unknown>(4_294_967_295)],
    [
      'the same as a part before it',
      () => {
        postMessage({ type: 'items', items: new Array<unknown>(4_294_967_295) });
        return [];
      },
    ],
    [
      'no answer, and as its progress lists that lead to each other',
      () => {
        // Small on the way to the page, but half a minute of work for whoever takes it for a number.
        // Every further level doubles that.
        let progress: unknown[] = [];
        for (let level = 0; level < 28; level += 1) progress = [progress, progress];
        postMessage({ type: 'progress', share: progress });
        return [];
      },
    ],
    [
      'as agreed, but gives no number as its progress',
      () => {
        for (const share of [Number.NaN, 'half', null, undefined, {}, -1, Infinity]) {
          postMessage({ type: 'progress', share });
        }
        return ['[{"type":"heading","level":1,"words":[{"start":2,"end":7}]}]'];
      },
    ],
    [
      'as agreed, but gives many small parts as well',
      () => {
        for (let part = 0; part < 2_000; part += 1) postMessage({ type: 'items', items: ['x'] });
        return ['[{"type":"heading","level":1,"words":[{"start":2,"end":7}]}]'];
      },
    ],
    ['something that is not JSON', () => ['<img src=x onerror=alert(1)>']],
    [
      'words of its own',
      () => ['[{"type":"paragraph","lines":[[{"start":0,"end":7}]],"words":"x"}]'],
    ],
    [
      'a place outside the text',
      () => ['[{"type":"paragraph","lines":[[{"start":0,"end":999}]]}]'],
    ],
    ['a list with far too much in place of a text', () => [['['.repeat(50_000_000)]]],
    ['fifty million characters', () => ['['.repeat(50_000_000)]],
    ['a list without an end', () => [`[${'[],'.repeat(5_000_000)}`]],
  ];
  for (const [what, answer] of answers) {
    test(`with a plugin that answers ${what} should not show its answer`, async ({
      open,
      watched,
    }) => {
      const opened = await open({ answer });

      await expectOneFailure(opened, watched.findings);
    });
  }

  test('with a plugin that never ends should stop it, while the board stays usable', async ({
    open,
    watched,
  }) => {
    const opened = await open({
      answer: () => {
        for (;;);
      },
    });
    await opened.tried();

    await expectUsable(opened.page, 700);

    expect(opened.page.workers().filter(isForPlugins)).toHaveLength(1);
    await expectOneFailure(opened, watched.findings);
  });
}

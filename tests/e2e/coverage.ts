import { mkdir, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  test as base,
  type BrowserContext,
  type Page,
  type PlaywrightTestArgs,
  type PlaywrightTestOptions,
  type PlaywrightWorkerArgs,
  type PlaywrightWorkerOptions,
  type TestType,
} from '@playwright/test';
import type { BundledModule } from './bundle.ts';
import { checksumOf, cutModules, modulesUrl } from './module-coverage.ts';

/** What one test has executed. The file names nothing but paths, checksums and counts. */
export interface TestCoverage {
  readonly spec: string;
  readonly scripts: readonly ScriptCoverage[];
}

/** How often each part of a delivered script ran. The checksum stands in for its text. */
export interface ScriptCoverage {
  readonly path: string;
  readonly checksum: string;
  readonly functions: readonly { readonly ranges: readonly Range[] }[];
}

interface Range {
  readonly startOffset: number;
  readonly endOffset: number;
  readonly count: number;
}

/** Counts what the pages of a context execute, until the page or the context closes. */
function countContext(
  context: BrowserContext,
  scripts: ScriptCoverage[],
  modules: readonly BundledModule[],
): void {
  const running = new Map<Page, Promise<void>>();

  async function finish(page: Page): Promise<void> {
    const started = running.get(page);
    if (started === undefined || page.isClosed()) return;
    running.delete(page);
    await started;
    for (const { url, source, functions } of await page.coverage.stopJSCoverage()) {
      const { pathname } = new URL(url);
      if (!pathname.endsWith('.js') || source === undefined) continue;
      const counted = functions.map(({ ranges }) => ({ ranges }));
      if (url === modulesUrl) scripts.push(...cutModules(modules, source, counted));
      else scripts.push({ path: pathname, checksum: checksumOf(source), functions: counted });
    }
  }

  context.on('page', (page) => {
    running.set(page, page.coverage.startJSCoverage({ resetOnNavigation: false }));
    const close = page.close.bind(page);
    page.close = async (options) => {
      await finish(page);
      await close(options);
    };
  });
  const newPage = context.newPage.bind(context);
  context.newPage = async () => {
    const page = await newPage();
    await running.get(page);
    return page;
  };
  const close = context.close.bind(context);
  context.close = async (options) => {
    await Promise.all(context.pages().map(finish));
    await close(options);
  };
}

interface CountingFixtures {
  readonly countedCode: undefined;
}
interface CountingOptions {
  /** Modules a test has bundled itself and runs without the app. */
  readonly modules: readonly BundledModule[];
}

/** What a test gets that counts: everything of the tool, and what is needed for counting. */
export type CountingTest<Own = object, OwnOfWorker = object> = TestType<
  PlaywrightTestArgs & PlaywrightTestOptions & CountingFixtures & Own,
  PlaywrightWorkerArgs & PlaywrightWorkerOptions & CountingOptions & OwnOfWorker
>;

/** The base of all tests of a suite. Only a run with a directory for it counts, and only in Chromium. */
export function countingTest(directory: string | undefined): CountingTest {
  return base.extend<CountingFixtures, CountingOptions>({
    modules: [[], { scope: 'worker' }],
    countedCode: [
      async ({ browser, browserName, modules }, use, { file, testId, retry, workerIndex }) => {
        if (directory === undefined || browserName !== 'chromium') {
          await use(undefined);
          return;
        }
        const scripts: ScriptCoverage[] = [];
        const newContext = browser.newContext.bind(browser);
        browser.newContext = async (options) => {
          const context = await newContext(options);
          countContext(context, scripts, modules);
          return context;
        };
        await use(undefined);
        browser.newContext = newContext;
        await mkdir(directory, { recursive: true });
        const name = `${testId}-${String(retry)}-${String(workerIndex)}.json.gz`;
        const counted: TestCoverage = { spec: basename(file), scripts };
        await writeFile(`${directory}/${name}`, gzipSync(JSON.stringify(counted)));
      },
      { auto: true },
    ],
  });
}

export const test = countingTest(process.env['ZUKUMI_COVERAGE']);

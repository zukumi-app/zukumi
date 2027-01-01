import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, Page } from '@playwright/test';
import { bundleWithMap, type BundledModule } from './bundle.ts';
import { countingTest, type CountingTest } from './coverage.ts';
import { checksumOf, modulesUrl } from './module-coverage.ts';
import { watching, type WatchFixtures } from './watched.ts';

const counts = process.env['ZUKUMI_COVERAGE'];
/** Named by their checksum, so that no other state can take their place. */
const builds = fileURLToPath(new URL('../../node_modules/.coverage/modules', import.meta.url));

interface ModuleFixtures {
  /** Opens an empty page of the app's origin that offers the module as `tested`. */
  readonly openPage: () => Promise<Page>;
}

/**
 * Loads a module of the web app without the app around it. The page is the real shell of the server
 * with its content policy, because browsers do not let invented pages open local connections.
 */
export async function openModulePage(context: BrowserContext, script: string): Promise<Page> {
  const page = await context.newPage();
  await page.addInitScript({ content: `${script};globalThis.tested = tested;` });
  // Empty instead of missing, because Firefox warns about every module it cannot load.
  await page.route('**/_nuxt/**', (route) =>
    route.request().resourceType() === 'script'
      ? route.fulfill({ contentType: 'text/javascript', body: '' })
      : route.abort(),
  );
  await page.goto('/');
  await page.waitForFunction(() => 'tested' in globalThis);
  return page;
}

async function keepBuild({ code, map }: BundledModule): Promise<void> {
  await mkdir(builds, { recursive: true });
  const file = `${builds}/${checksumOf(code)}.js`;
  await writeFile(file, code);
  await writeFile(`${file}.map`, map);
}

/** Several modules offer their exports together. */
export function testWithModule(
  ...paths: string[]
): CountingTest<ModuleFixtures & WatchFixtures, { readonly script: string }> {
  const base = watching(countingTest(counts === undefined ? undefined : `${counts}/modules`));
  return base.extend<ModuleFixtures, { readonly script: string }>({
    modules: [
      async ({}, use) => {
        const bundled = await Promise.all(paths.map((path) => bundleWithMap(path)));
        if (counts !== undefined) await Promise.all(bundled.map(keepBuild));
        await use(bundled);
      },
      { scope: 'worker' },
    ],
    script: [
      async ({ modules }, use) => {
        const parts = modules.map(({ code }) => `(() => { ${code}; return tested; })()`);
        await use(
          `var tested = Object.assign({}, ${parts.join(', ')});\n//# sourceURL=${modulesUrl}\n`,
        );
      },
      { scope: 'worker' },
    ],
    openPage: async ({ context, script }, use) => {
      await use(() => openModulePage(context, script));
    },
  });
}

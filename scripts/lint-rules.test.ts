import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { expect, it, vi } from 'vitest';

// The first run loads the type information of the whole workspace.
vi.setConfig({ testTimeout: 60_000 });

const eslint = new ESLint({
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  // The examples exist in memory only, so the type service has to accept them.
  overrideConfig: {
    files: ['{packages,apps}/**/*.{ts,vue}'],
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            'packages/engine/src/example*.ts',
            'packages/plugins/src/example.ts',
            'apps/web/app/example.ts',
            'apps/web/app/components/ExampleText.vue',
          ],
        },
      },
    },
  },
});

async function rulesBrokenBy(filePath: string, source: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(source, { filePath });
  return (result?.messages ?? []).map(({ ruleId }) => ruleId);
}

/** What the script of an example uses. Rules that know the types would complain about unknown names. */
const known = `export declare const text: (key: string) => string;
export declare const announce: (message: string) => void;
export declare const showNotice: (notice: { text: string }) => void;
export declare const name: string;
`;

function component(template: string): string {
  return `<script setup lang="ts">\nconst text = (key: string) => key;\n</script>\n\n<template>\n  ${template}\n</template>\n`;
}

it.each([
  ['@typescript-eslint/no-explicit-any', 'export const value: any = 1;\n'],
  ['@typescript-eslint/ban-ts-comment', '// @ts-ignore\nexport const value: number = "";\n'],
  ['no-console', 'console.log(1);\nexport {};\n'],
  ['no-restricted-globals', "export const response = fetch('/api/me');\n"],
  ['@typescript-eslint/no-floating-promises', 'Promise.resolve(1);\nexport {};\n'],
])('with a violation of %s should report it', async (rule, source) => {
  expect(await rulesBrokenBy('packages/engine/src/example.ts', source)).toContain(rule);
});

it.each([
  ['no-undef', "export const answer = fetch('/api/me');\n"],
  ['no-undef', "export const kept = indexedDB.open('zukumi');\n"],
  ['no-undef', "export const others = new BroadcastChannel('zukumi');\n"],
  ['no-restricted-globals', 'export const everything = globalThis;\n'],
  ['no-restricted-globals', 'export const now = Date.now();\n'],
  ['no-restricted-properties', 'export const chance = Math.random();\n'],
  ['no-restricted-syntax', "export const more = import('./more.ts');\n"],
])('with a plugin that knows more than its text should break %s: %s', async (rule, source) => {
  expect(await rulesBrokenBy('packages/plugins/src/example.ts', source)).toContain(rule);
});

it.each([
  ['apps/web/app/example.ts', 'Promise.resolve(1);\nexport {};\n'],
  [
    'apps/web/app/components/ExampleText.vue',
    '<script setup lang="ts">\nPromise.resolve(1);\n</script>\n\n<template><p /></template>\n',
  ],
])('with a promise nobody waits for in %s should report it', async (path, source) => {
  expect(await rulesBrokenBy(path, source)).toContain('@typescript-eslint/no-floating-promises');
});

it.each([
  'export const isLost = (gl: WebGL2RenderingContext) => gl.isContextLost();\n',
  "export const open = (canvas: HTMLCanvasElement) => canvas.getContext('webgl2');\n",
  'export const clear = (gl: { clear(): void }) => { gl.clear(); };\n',
])('with WebGL outside its place in "%s" should report it', async (source) => {
  expect(await rulesBrokenBy('packages/engine/src/example.ts', source)).toContain(
    'no-restricted-syntax',
  );
});

it.each([
  'export const free = (device: GPUDevice): void => { device.destroy(); };\n',
  'export const has = (page: Navigator): boolean => page.gpu !== undefined;\n',
  "export const open = (canvas: HTMLCanvasElement) => canvas.getContext('webgpu');\n",
])('with WebGPU outside its place in "%s" should report it', async (source) => {
  expect(await rulesBrokenBy('packages/engine/src/example.ts', source)).toContain(
    'no-restricted-syntax',
  );
});

it.each([
  ['regexp/no-super-linear-backtracking', 'export const isLong = /^a+a+$/.test(name);\n'],
  ['unicorn/no-thenable', 'export const answer = { then: 1 };\n'],
  [
    'no-unsafe-finally',
    'export function run(): number {\n  try {\n    return 1;\n  } finally {\n    return 2;\n  }\n}\n',
  ],
])('with a mistake that %s knows should report it', async (rule, source) => {
  expect(await rulesBrokenBy('packages/engine/src/example.ts', source)).toContain(rule);
});

it('with a test that expects nothing should report it', async () => {
  const source = "import { it } from 'vitest';\nit('with a should b', () => undefined);\n";

  const rules = await rulesBrokenBy('packages/engine/src/example.test.ts', source);

  expect(rules).toContain('vitest/expect-expect');
});

it('with a picture without a description should report it', async () => {
  const rules = await rulesBrokenBy(
    'apps/web/app/components/ExampleText.vue',
    component('<img src="/a.png">'),
  );

  expect(rules).toContain('vuejs-accessibility/alt-text');
});

it('with WebGPU in its place should report nothing', async () => {
  const source = 'export const free = (device: GPUDevice): void => { device.destroy(); };\n';

  expect(await rulesBrokenBy('packages/engine/src/render/gpu/surface.ts', source)).toEqual([]);
});

it('with WebGL in its place should report nothing', async () => {
  const source = 'export const clear = (gl: WebGL2RenderingContext): void => { gl.clear(0); };\n';

  expect(await rulesBrokenBy('packages/engine/src/render/webgl.ts', source)).toEqual([]);
});

it('with a skipped test should report it', async () => {
  const source = "import { it } from 'vitest';\nit.skip('with a should b', () => undefined);\n";

  const rules = await rulesBrokenBy('packages/engine/src/example.test.ts', source);

  expect(rules).toContain('no-restricted-syntax');
});

it.each([
  ['vue/no-bare-strings-in-template', '<p>Save</p>'],
  ['vue/no-bare-strings-in-template', '<button aria-label="Close"></button>'],
  ['vue/no-bare-strings-in-template', '<UFormField label="Name" />'],
  ['vue/no-restricted-syntax', '<UButton :label="\'Save\'" />'],
  ['vue/no-restricted-syntax', "<p>{{ $t('home.claim') }}</p>"],
  ['vue/no-restricted-syntax', '<button v-tip="{ text: \'Save\' }" />'],
  ['vue/no-bare-strings-in-template', '<img alt="A picture" src="/a.png">'],
])('SPR-01 AK1: with fixed text should report %s for %s', async (rule, template) => {
  const rules = await rulesBrokenBy('apps/web/app/components/ExampleText.vue', component(template));

  expect(rules).toContain(rule);
});

it.each([
  "announce('Saved');",
  'showNotice({ text: `Deleted` });',
  "showNotice({ text: 'Deleted' });",
  "export const hint = 'Try it again';",
  'export const hint = (name: string) => `Shared with $'.concat('{name}`;'),
])('SPR-01 AK1: with fixed text in the script "%s" should report it', async (source) => {
  expect(await rulesBrokenBy('apps/web/app/example.ts', source)).toContain('no-restricted-syntax');
});

it.each([
  "announce(text('done.added'));",
  "export const action = { label: 'common.undo' };",
  "export const failure = new Error('A board needs a person');",
  "export const style = 'flex items-center';",
  "export const isEnd = (key: string): boolean => key === 'Escape';",
])('SPR-01 AK1: with no fixed text in the script "%s" should report nothing', async (source) => {
  expect(await rulesBrokenBy('apps/web/app/example.ts', known + source)).toEqual([]);
});

it.each([
  "export const line = text('board.shared') + name;",
  'export const line = `$'.concat("{text('board.shared')} $", '{name}`;'),
  "export const line = [text('board.shared'), text('board.by')].join(' ');",
])('SPR-01 AK3: with a sentence put together in "%s" should report it', async (source) => {
  expect(await rulesBrokenBy('apps/web/app/example.ts', source)).toContain('no-restricted-syntax');
});

it('SPR-01 AK3: with a sentence put together in a template should report it', async () => {
  const template = "<p>{{ text('board.shared') + text('board.by') }}</p>";

  const rules = await rulesBrokenBy('apps/web/app/components/ExampleText.vue', component(template));

  expect(rules).toContain('vue/no-restricted-syntax');
});

it.each([
  '<p class="mt-2 pl-4" />',
  '<p class="md:text-left" />',
  '<p :class="{ \'mr-2\': true }" />',
])('SPR-06 AK3: with a physical side in %s should report it', async (template) => {
  const rules = await rulesBrokenBy('apps/web/app/components/ExampleText.vue', component(template));

  expect(rules).toContain('vue/no-restricted-syntax');
});

it('SPR-06 AK3: with logical sides should report nothing', async () => {
  const template = '<p class="ms-2 pe-4 text-start rounded-s-md">{{ text(\'board.shared\') }}</p>';

  const rules = await rulesBrokenBy('apps/web/app/components/ExampleText.vue', component(template));

  expect(rules).toEqual([]);
});

it.each([
  ['a place for messages that disappears', '<p role="status" class="mt-2 empty:hidden" />', true],
  ['a place for messages that stays', '<p role="status" class="mt-2 empty:sr-only" />', false],
  ['any other part that disappears', '<p class="mt-2 empty:hidden" />', false],
])('BAR-05 AK1: with %s should report it: %s, %s', async (_case, template, isReported) => {
  const rules = await rulesBrokenBy('apps/web/app/components/ExampleText.vue', component(template));

  expect(rules.includes('vue/no-restricted-syntax')).toBe(isReported);
});

it.each(['<UDrawer />', '<LazyUDrawer />', '<u-drawer />'])(
  'with the unlicensed drawer as %s should report it',
  async (template) => {
    const rules = await rulesBrokenBy(
      'apps/web/app/components/ExampleText.vue',
      component(template),
    );

    expect(rules).toContain('vue/no-restricted-syntax');
  },
);

it.each([
  "import { DrawerRoot } from 'vaul-vue';",
  "import { UDrawer } from '#components';",
  "import Drawer from '@nuxt/ui/components/Drawer.vue';",
  "import Drawer from '#ui/components/Drawer.vue';",
])('with the unlicensed drawer in "%s" should report it', async (source) => {
  expect(await rulesBrokenBy('apps/web/app/example.ts', source)).toContain('no-restricted-imports');
});

it('SPR-01 AK1: with text from the tables should report nothing', async () => {
  const template = `<UButton :label="text('scheme.dark')" class="w-full" />`;

  const rules = await rulesBrokenBy('apps/web/app/components/ExampleText.vue', component(template));

  expect(rules).toEqual([]);
});

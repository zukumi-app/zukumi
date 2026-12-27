import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { expect, it, vi } from 'vitest';

// The first run loads the type information of the whole workspace.
vi.setConfig({ testTimeout: 60_000 });

const eslint = new ESLint({
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  // The examples exist in memory only, so the type service has to accept them.
  overrideConfig: {
    files: ['packages/**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['packages/engine/src/example*.ts'] },
      },
    },
  },
});

async function rulesBrokenBy(filePath: string, source: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(source, { filePath });
  return (result?.messages ?? []).map(({ ruleId }) => ruleId);
}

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
  'export const isLost = (gl: WebGL2RenderingContext) => gl.isContextLost();\n',
  "export const open = (canvas: HTMLCanvasElement) => canvas.getContext('webgl2');\n",
  'export const clear = (gl: { clear(): void }) => { gl.clear(); };\n',
])('with WebGL outside its place in "%s" should report it', async (source) => {
  expect(await rulesBrokenBy('packages/engine/src/example.ts', source)).toContain(
    'no-restricted-syntax',
  );
});

it('with WebGL in its place should report nothing', async () => {
  const source = 'export const clear = (gl: WebGL2RenderingContext) => { gl.clear(0); };\n';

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
  'export const hint = (name: string) => `Shared with ${name}`;',
])('SPR-01 AK1: with fixed text in the script "%s" should report it', async (source) => {
  expect(await rulesBrokenBy('apps/web/app/example.ts', source)).toContain('no-restricted-syntax');
});

it.each([
  "announce(text('done.added'));",
  "export const action = { label: 'common.undo' };",
  "export const failure = new Error('A board needs a person');",
  "export const style = 'flex items-center';",
  "export const isEnd = (key: string) => key === 'Escape';",
])('SPR-01 AK1: with no fixed text in the script "%s" should report nothing', async (source) => {
  expect(await rulesBrokenBy('apps/web/app/example.ts', source)).toEqual([]);
});

it.each([
  "export const line = text('board.shared') + name;",
  "export const line = `${text('board.shared')} ${name}`;",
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

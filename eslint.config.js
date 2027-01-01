import { defineConfig } from 'eslint/config';
import pluginVue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';
import { pluginConfigs } from './eslint.plugins.js';
import { componentRules, strictRules } from './eslint.rules.js';

const spokenAttributes = [
  'title',
  'alt',
  'placeholder',
  'label',
  'description',
  'text',
  'aria-label',
  'aria-description',
  'aria-placeholder',
  'aria-roledescription',
  'aria-valuetext',
];

// Its licence is not known, so none of its code may reach a browser.
const unlicensedDrawer = 'The drawer needs a package without a known licence. Use USlideover.';

const focusedOrSkippedTests = {
  selector:
    'MemberExpression[object.name=/^(it|test|describe)$/][property.name=/^(only|skip|todo|fixme)$/]',
  message: 'Tests are neither focused nor skipped.',
};

// The checker does not compare the body with the signatures, so they are an assertion in disguise.
const claimingOverloads = [
  'TSDeclareFunction[declare=false]',
  'MethodDefinition > TSEmptyBodyFunctionExpression',
].map((selector) => ({
  selector,
  message: 'One signature for each function. Prove a type with a schema or a guard that looks.',
}));

const webGlOutsideItsPlace = [
  'Identifier[name=/^WebGL/]',
  'Literal[value=/^webgl/i]',
  'MemberExpression[object.name="gl"]',
  'MemberExpression[object.property.name="gl"]',
].map((selector) => ({
  selector,
  message: 'Only the WebGL surface knows WebGL, so that another renderer can take its place.',
}));

const webGpuOutsideItsPlace = [
  'Identifier[name=/^GPU/]',
  'MemberExpression[property.name="gpu"]',
  'CallExpression[callee.property.name="getContext"] > Literal[value="webgpu"]',
].map((selector) => ({
  selector,
  message: 'Only the WebGPU surface knows WebGPU, so that the board also works without it.',
}));

const graphicsOutsideTheirPlace = [...webGlOutsideItsPlace, ...webGpuOutsideItsPlace];

const onlyItsText =
  'A plugin knows its text and nothing else, so the same text always reads the same.';

const spokenText = 'Visible and announced text comes from the translation tables.';
const spokenProperty = `Property[key.name=/^(${spokenAttributes.filter((name) => !name.includes('-')).join('|')}|ariaLabel)$/]`;
const fixedText = [
  // A capital and a second word make a sentence. Messages of errors only appear in logs.
  ':not(NewExpression) > Literal[value=/^\\p{Lu}\\p{Ll}*,? \\p{L}/u]',
  ':not(NewExpression) > TemplateLiteral > TemplateElement[value.raw=/^\\p{Lu}\\p{Ll}*,? /u]',
  // Single words too, wherever people read or hear them. Keys of the tables contain a dot.
  'CallExpression[callee.name="announce"] > :matches(Literal, TemplateLiteral)',
  ...[
    'Literal[value=/^\\p{L}[^.]*$/u]',
    'TemplateLiteral > TemplateElement[value.raw=/^\\p{L}[^.]*$/u]',
  ].map((value) => `${spokenProperty} > ${value}`),
].map((selector) => ({
  selector,
  message: spokenText,
}));

const physicalSide = {
  value:
    '/(^|[\\s:])-?(([mp]|scroll-[mp]|border-|rounded-)[lr]|rounded-[tb][lr]|text-(left|right)|float-(left|right))(-|\\s|$)/',
  message: 'Use logical sides (ms-, pe-, text-start), so that a language from right to left fits.',
};

const textCall = 'CallExpression[callee.name="text"]';
// Other languages need another order, so a sentence is one entry with placeholders.
const composedText = [
  `BinaryExpression[operator="+"] > ${textCall}`,
  `TemplateLiteral > ${textCall}`,
  `CallExpression[callee.property.name="join"] > MemberExpression > ArrayExpression > ${textCall}`,
].map((selector) => ({
  selector,
  message: 'A sentence is one entry with placeholders, never put together from parts.',
}));

export default defineConfig(
  {
    // Only what a command writes and git does not keep.
    ignores: ['**/dist/', '**/.nuxt/', '**/.output/', '**/.data/'],
  },
  // Nobody can switch a rule off from within a file.
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' } },
  {
    files: ['**/*.{js,ts,vue}'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    // The same for all files. Every other list of extensions would load all types once more.
    languageOptions: { parserOptions: { projectService: true, extraFileExtensions: ['.vue'] } },
    rules: {
      ...strictRules,
      'no-restricted-syntax': ['error', ...claimingOverloads],
      // A module class of the framework may consist of its decorator only.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,vue}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '#components',
              importNames: ['UDrawer', 'LazyUDrawer'],
              message: unlicensedDrawer,
            },
          ],
          patterns: [
            {
              regex: '^vaul-vue(/|$)|^(@nuxt/ui|#ui)/.*/Drawer(\\.vue)?$',
              message: unlicensedDrawer,
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.vue'],
    extends: [pluginVue.configs['flat/recommended']],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    rules: {
      ...componentRules,
      'vue/no-bare-strings-in-template': [
        'error',
        { attributes: { '/.+/': spokenAttributes }, directives: ['v-text'] },
      ],
      'vue/no-restricted-syntax': [
        'error',
        {
          selector: `VAttribute[directive=true][key.argument.name=/^(${spokenAttributes.join('|')})$/] > VExpressionContainer > :matches(Literal, TemplateLiteral)`,
          message: spokenText,
        },
        {
          selector:
            'VAttribute[directive=true][key.name.name="tip"] Property[key.name="text"] > :matches(Literal, TemplateLiteral)',
          message: spokenText,
        },
        ...[
          `VAttribute[key.name="class"] > VLiteral[value=${physicalSide.value}]`,
          `VAttribute[key.name.name="bind"] Literal[value=${physicalSide.value}]`,
        ].map((selector) => ({ selector, message: physicalSide.message })),
        {
          selector: 'VExpressionContainer CallExpression[callee.name=/^\\$(t|rt|tm|te)$/]',
          message: 'Use useText, which only accepts existing keys.',
        },
        { selector: 'VElement[rawName=/^(lazy-?)?u-?drawer$/i]', message: unlicensedDrawer },
        {
          selector: 'VElement[rawName=/^u-?tooltip$/i]',
          message: 'Use the directive v-tip. What tooltips of the library need is not loaded.',
        },
        {
          // Whatever is empty is taken out, together with its place.
          selector:
            'VStartTag:has(VAttribute[key.name="role"][value.value="status"]) > VAttribute[key.name="class"][value.value=/\\bempty:hidden\\b/]',
          message:
            'Screen readers only announce what changes in a place they know. Use empty:sr-only.',
        },
        {
          selector: 'VElement[rawName=/^nuxt-?link$/i]',
          message: 'Use RouterLink. The link of the framework only costs time to load.',
        },
        ...composedText.map(({ selector, message }) => ({
          selector: `VExpressionContainer ${selector}`,
          message,
        })),
      ],
      // Formatting belongs to Prettier.
      'vue/html-self-closing': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/html-indent': 'off',
      'vue/html-closing-bracket-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
    },
  },
  {
    files: ['packages/engine/src/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...[
          'fetch',
          'XMLHttpRequest',
          'WebSocket',
          'EventSource',
          'localStorage',
          'sessionStorage',
          'indexedDB',
        ].map((name) => ({ name, message: 'The engine knows neither network nor storage.' })),
      ],
    },
  },
  {
    files: ['packages/plugins/src/**/*.ts'],
    rules: {
      // Only the language itself is known here, so this covers all that browsers add to it.
      'no-undef': 'error',
      'no-restricted-globals': [
        'error',
        ...['globalThis', 'Date'].map((name) => ({ name, message: onlyItsText })),
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: onlyItsText },
      ],
      'no-restricted-syntax': [
        'error',
        ...claimingOverloads,
        { selector: 'ImportExpression', message: onlyItsText },
      ],
    },
  },
  {
    files: ['packages/engine/dev/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...claimingOverloads, ...graphicsOutsideTheirPlace],
    },
  },
  {
    files: ['packages/engine/src/**/*.ts', 'apps/web/app/**/*.{ts,vue}'],
    // Styles of the component library, and examples for tests.
    ignores: ['apps/web/app/app.config.ts', '**/test-support.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...claimingOverloads,
        ...graphicsOutsideTheirPlace,
        ...fixedText,
        ...composedText,
      ],
    },
  },
  {
    files: ['packages/engine/src/render/{webgl,webgl-card,shaders}.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...claimingOverloads,
        ...webGpuOutsideItsPlace,
        ...fixedText,
      ],
    },
  },
  {
    files: ['packages/engine/src/render/gpu/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...claimingOverloads,
        ...webGlOutsideItsPlace,
        ...fixedText,
      ],
    },
  },
  {
    files: ['**/*.test.ts', 'tests/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', ...claimingOverloads, focusedOrSkippedTests] },
  },
  pluginConfigs,
);

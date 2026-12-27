import pluginVue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';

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

const unusedVariables = {
  ignoreRestSiblings: true,
  varsIgnorePattern: '^_',
  argsIgnorePattern: '^_',
};

// Its licence is not known, so none of its code may reach a browser.
const unlicensedDrawer = 'The drawer needs a package without a known licence. Use USlideover.';

const focusedOrSkippedTests = {
  selector:
    'MemberExpression[object.name=/^(it|test|describe)$/][property.name=/^(only|skip|todo|fixme)$/]',
  message: 'Tests are neither focused nor skipped.',
};

const webGlOutsideItsPlace = [
  'Identifier[name=/^WebGL/]',
  'Literal[value=/^webgl/i]',
  'MemberExpression[object.name="gl"]',
  'MemberExpression[object.property.name="gl"]',
].map((selector) => ({
  selector,
  message: 'Only the WebGL surface knows WebGL, so that another renderer can take its place.',
}));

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

export default tseslint.config(
  {
    ignores: ['**/dist/', '**/.nuxt/', '**/.output/', '**/.data/', '**/generated/', 'docs/'],
  },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  {
    files: ['**/*.{js,ts,vue}'],
    rules: { 'no-console': 'error', eqeqeq: 'error' },
  },
  {
    files: ['**/*.ts'],
    ignores: ['apps/web/**'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      // A module class of the framework may consist of its decorator only.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      '@typescript-eslint/no-unused-vars': ['error', unusedVariables],
      // Framework hooks must be asynchronous even without waiting for anything.
      '@typescript-eslint/require-await': 'off',
    },
  },
  {
    // Types come from the framework build, so the type checker covers the rules that need them.
    files: ['apps/web/**/*.{ts,vue}'],
    extends: [tseslint.configs.strict, tseslint.configs.stylistic],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', unusedVariables],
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
      'vue/block-lang': ['error', { script: { lang: 'ts' } }],
      'vue/no-v-html': 'error',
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
    // The framework derives addresses from these names, they are never used as elements.
    files: ['apps/web/app/*.vue', 'apps/web/app/pages/**/*.vue'],
    rules: { 'vue/multi-word-component-names': 'off' },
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
    files: ['packages/engine/dev/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', ...webGlOutsideItsPlace] },
  },
  {
    files: ['packages/engine/src/**/*.ts', 'apps/web/app/**/*.{ts,vue}'],
    // Styles of the component library, and examples for tests.
    ignores: ['apps/web/app/app.config.ts', '**/test-support.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...webGlOutsideItsPlace, ...fixedText, ...composedText],
    },
  },
  {
    files: ['packages/engine/src/render/{webgl,shaders}.ts'],
    rules: { 'no-restricted-syntax': ['error', ...fixedText] },
  },
  {
    files: ['**/*.test.ts', 'tests/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', focusedOrSkippedTests] },
  },
);

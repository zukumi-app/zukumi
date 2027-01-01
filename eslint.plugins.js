import vitest from '@vitest/eslint-plugin';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import importX from 'eslint-plugin-import-x';
import playwright from 'eslint-plugin-playwright';
import * as regexp from 'eslint-plugin-regexp';
import unicorn from 'eslint-plugin-unicorn';
import accessibility from 'eslint-plugin-vuejs-accessibility';

/** Each of them finds mistakes. What the plugin has on habits and spelling is left out. */
const mistakes = [
  'no-accessor-recursion',
  'no-accidental-bitwise-operator',
  'no-async-iterator-callback',
  'no-await-in-promise-methods',
  'no-boolean-sort-comparator',
  'no-chained-comparison',
  'no-collection-bracket-access',
  'no-confusing-array-with',
  'no-constant-zero-expression',
  'no-double-comparison',
  'no-duplicate-if-branches',
  'no-duplicate-logical-operands',
  'no-duplicate-set-values',
  'no-impossible-length-comparison',
  'no-incomplete-accessor-override',
  'no-incorrect-query-selector',
  'no-ineffective-csp-directives',
  'no-instanceof-builtins',
  'no-invalid-argument-count',
  'no-invalid-boolean-attribute-value',
  'no-invalid-character-comparison',
  'no-invalid-dom-token',
  'no-invalid-fetch-options',
  'no-invalid-integrity',
  'no-invalid-intl-options',
  'no-invalid-property-descriptor',
  'no-invalid-remove-event-listener',
  'no-invalid-response-options',
  'no-invalid-style-set-property',
  'no-invalid-temporal-arithmetic',
  'no-invalid-url-protocol-comparison',
  'no-invalid-well-known-symbol-methods',
  'no-late-current-target-access',
  'no-late-event-control',
  'no-misrefactored-assignment',
  'no-negation-in-equality-check',
  'no-object-methods-with-collections',
  'no-prevent-default-in-passive-listener',
  'no-redundant-comparison',
  'no-selector-as-dom-name',
  'no-shorthand-property-overrides',
  'no-single-promise-in-promise-methods',
  'no-subtraction-comparison',
  'no-thenable',
  'no-typeof-undefined',
  'no-uncalled-method',
  'no-undeclared-class-members',
  'no-unsafe-json-serialization',
  'no-unsafe-promise-all-settled-values',
  'no-unsafe-property-key',
  'no-unsafe-sqlite-interpolation',
  'no-using-resource-escape',
  'no-xor-as-exponentiation',
  'require-number-to-fixed-digits-argument',
  'require-proxy-trap-boolean-return',
  'require-text-decoder-streaming',
  'throw-new-error',
];

const accessibilityRules = {
  ...accessibility.configs.recommended.rules,
  'vuejs-accessibility/heading-has-content': [
    'error',
    { accessibleChildren: ['BoardName', 'RouterLink'] },
  ],
  'vuejs-accessibility/label-has-for': [
    'error',
    { controlComponents: ['u-input'], required: { some: ['nesting', 'id'] } },
  ],
  // Dialogs and panels put the focus where people go on.
  'vuejs-accessibility/no-autofocus': 'off',
  // Lists keep the focus in their field, and panels listen for the keys of what lies in them.
  'vuejs-accessibility/click-events-have-key-events': 'off',
  'vuejs-accessibility/interactive-supports-focus': 'off',
  'vuejs-accessibility/no-static-element-interactions': 'off',
};

/** Rules of further plugins. Browser tests check the accessibility of whole pages. */
export const pluginConfigs = [
  {
    files: ['**/*.{js,ts,vue}'],
    plugins: { 'import-x': importX, regexp, unicorn },
    settings: { 'import-x/resolver-next': [createTypeScriptImportResolver()] },
    rules: {
      ...regexp.configs['flat/recommended'].rules,
      // Only another way to write the same.
      'regexp/no-unused-capturing-group': 'off',
      'regexp/prefer-range': 'off',
      'regexp/prefer-w': 'off',
      'regexp/use-ignore-case': 'off',
      'import-x/no-cycle': 'error',
      'import-x/no-duplicates': 'error',
      'import-x/no-extraneous-dependencies': 'error',
      'import-x/no-self-import': 'error',
      ...Object.fromEntries(mistakes.map((name) => [`unicorn/${name}`, 'error'])),
    },
  },
  {
    files: ['apps/web/**/*.vue'],
    plugins: { 'vuejs-accessibility': accessibility },
    rules: accessibilityRules,
  },
  {
    files: ['**/*.test.ts'],
    plugins: { vitest },
    rules: {
      ...vitest.configs.recommended.rules,
      'vitest/expect-expect': [
        'error',
        { assertFunctionNames: ['expect', 'expect*', 'vi.waitUntil', 'stateWith', 'holds'] },
      ],
      'vitest/no-standalone-expect': ['error', { additionalTestBlockFunctions: ['beforeEach'] }],
      // Tests with random input look at what has happened. Long groups are divided under one name.
      'vitest/no-conditional-expect': 'off',
      'vitest/no-identical-title': 'off',
      // With fake timers a test has to expect the failure before the time runs.
      'vitest/valid-expect': 'off',
    },
  },
  {
    files: ['tests/**/*.spec.ts'],
    plugins: { playwright },
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      'playwright/expect-expect': [
        'error',
        { assertFunctionNames: ['takePicture', 'judgeRun'], assertFunctionPatterns: ['^expect'] },
      ],
      // Browsers and devices differ, and lists of cases share their steps.
      'playwright/no-conditional-expect': 'off',
      'playwright/no-conditional-in-test': 'off',
      'playwright/no-identical-title': 'off',
      'playwright/no-standalone-expect': 'off',
      // Used on purpose, where the usual way would wait or refuse.
      'playwright/no-force-option': 'off',
      'playwright/no-networkidle': 'off',
      'playwright/prefer-to-have-count': 'off',
      // Takes types and globals of the page for variables of the test.
      'playwright/no-unsafe-references': 'off',
    },
  },
  {
    // They only read texts of the project itself.
    files: ['{tests,scripts}/**/*.ts'],
    rules: { 'regexp/no-super-linear-backtracking': 'off' },
  },
];

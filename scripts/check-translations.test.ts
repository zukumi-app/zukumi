import { expect, it } from 'vitest';
import {
  findAreaGaps,
  findFixedLanguages,
  findRepeatedKeys,
  findTranslationGaps,
  findUnclearNames,
  findUnloadedTexts,
} from './check-translations.ts';

const source = {
  board: { title: 'Board', greeting: 'Hello {name}', notes: '{count} note | {count} notes' },
};
const german = {
  board: { title: 'Board', greeting: 'Hallo {name}', notes: '{count} Notiz | {count} Notizen' },
};

function change(texts: Record<string, unknown>) {
  return { board: { ...german.board, ...texts } };
}

it('SPR-01 AK5: with a complete table for a further language should report nothing', () => {
  expect(findTranslationGaps(source, german, 'de')).toEqual([]);
});

it.each([
  [
    'a missing key',
    { board: { greeting: german.board.greeting, notes: german.board.notes } },
    'missing key "board.title"',
  ],
  ['a surplus key', change({ old: 'Alt' }), 'surplus key "board.old"'],
  ['an empty text', change({ title: ' ' }), 'empty text "board.title"'],
  [
    'a missing placeholder',
    change({ greeting: 'Hallo' }),
    'different placeholders in "board.greeting"',
  ],
  [
    'a renamed placeholder',
    change({ greeting: 'Hallo {person}' }),
    'different placeholders in "board.greeting"',
  ],
  [
    'a missing plural form',
    change({ notes: '{count} Notizen' }),
    'wrong number of plural forms in "board.notes"',
  ],
  [
    'an empty plural form',
    change({ notes: '{count} Notiz |' }),
    'empty plural form in "board.notes"',
  ],
])('SPR-01 AK2: with %s should report it', (_case, table, finding) => {
  expect(findTranslationGaps(source, table, 'de')).toEqual([`de: ${finding}`]);
});

it.each([
  ['every area', { board: {}, help: {} }, []],
  ['an area missing', { board: {} }, ['pl: missing area "help"']],
  ['an area no page loads', { board: {}, help: {}, old: {} }, ['pl: surplus area "old"']],
])('SPR-01 AK2: with %s in a file should report %j', (_case, texts, findings) => {
  expect(findAreaGaps(['board', 'help'], texts, 'pl')).toEqual(findings);
});

it('SPR-01 AK3: with Arabic should expect its six plural forms', () => {
  const [original, table] = [{ notes: 'a | b' }, { notes: '1 | 2 | 3 | 4 | 5 | 6' }];

  expect(findTranslationGaps(original, table, 'ar')).toEqual([]);
  expect(findTranslationGaps(original, original, 'ar')).toHaveLength(1);
});

it.each(['Hello ', ' Board'])(
  'SPR-01 AK3: with "%s" made to be joined with another text should report it',
  (title) => {
    const table = { board: { title } };

    expect(findTranslationGaps(table, table, 'en')).toEqual([
      'en: part of a sentence in "board.title"',
    ]);
  },
);

it('SPR-01 AK3: with a language of four plural forms should expect all four', () => {
  const twoForms = { notes: '{count} notatka | {count} notatki' };

  const findings = findTranslationGaps({ notes: source.board.notes }, twoForms, 'pl');

  expect(findings).toEqual(['pl: wrong number of plural forms in "notes"']);
});

it.each([
  ['{0} notes', 'a number'],
  ['{} notes', 'nothing'],
])('SPR-01 AK3: with the placeholder in "%s" named by %s should report it', (text) => {
  expect(findUnclearNames({ board: { notes: text } })).toEqual([
    'placeholder without a name in "board.notes"',
  ]);
});

it.each([{ title: 'Board' }, { Board: { title: 'Board' } }, { board: { 'title 2': 'Board' } }])(
  'SPR-01 AK4: with the unclear key in %j should report it',
  (table) => {
    expect(findUnclearNames(table)).toHaveLength(1);
  },
);

it('SPR-01 AK4: with keys naming place and meaning should report nothing', () => {
  expect(findUnclearNames(source)).toEqual([]);
});

it('SPR-01 AK2: with a gap in a list of texts should name the place', () => {
  const guides = { guides: [{ title: 'Write', steps: ['One', 'Two'] }] };

  const findings = findTranslationGaps(
    guides,
    { guides: [{ title: 'Schreiben', steps: ['Eins'] }] },
    'de',
  );

  expect(findings).toEqual(['de: missing key "guides.0.steps.1"']);
});

it('SPR-01 AK4: with a key in two areas should name both', () => {
  const tables = {
    common: { board: { title: 'Board' } },
    board: { board: { title: 'The board' } },
  };

  expect(findRepeatedKeys(tables)).toEqual(['key "board.title" is in "common" and in "board"']);
});

it.each([
  ['an import', "import('./texts/de.json')"],
  ['a comparison', "language === 'de'"],
  ['a region', "formats: 'de-DE'"],
])('SPR-01 AK5: with %s that names a language should report it', (_case, written) => {
  expect(findFixedLanguages({ 'a.ts': written }, ['de', 'nl'])).toEqual([
    'a.ts names the language "de"',
  ]);
});

it('SPR-01 AK5: with code that takes the language from the list should report nothing', () => {
  const written = 'tables[`./texts/$'.concat(
    "{language}.json`]; text('board.describe'); './desk'; '/details'",
  );

  expect(findFixedLanguages({ 'a.ts': written }, ['de'])).toEqual([]);
});

const tables = {
  common: { common: { close: 'Close' } },
  sharing: { share: { title: 'Share', rights: { view: 'View' } } },
};

it.each([
  ['a page', { 'pages/index.vue': "text('share.title')" }, 'pages/index.vue', 'share.title'],
  [
    'a part of a page',
    {
      'pages/index.vue': "import Dialog from '~/a/Dialog.vue';",
      'a/Dialog.vue': "text('share.title')",
    },
    'a/Dialog.vue',
    'share.title',
  ],
  [
    'a part that loads later without its texts',
    { 'pages/index.vue': "() => import('~/a/Dialog.vue')", 'a/Dialog.vue': "text('share.title')" },
    'a/Dialog.vue',
    'share.title',
  ],
  [
    'an automatic import',
    { 'pages/index.vue': 'useTitle()', 'composables/useTitle.ts': "text('share.title')" },
    'composables/useTitle.ts',
    'share.title',
  ],
  [
    'a composed key',
    { 'app.vue': 'text(`share.rights.$'.concat('{right}`)') },
    'app.vue',
    'share.rights.view',
  ],
])(
  'SPR-02 AK5: with %s using texts that are not loaded should report it',
  (_case, sources, path, key) => {
    expect(findUnloadedTexts(sources, tables)).toEqual([
      `${path} uses "${key}" without loading "sharing"`,
    ]);
  },
);

it.each([
  [
    'the page',
    {
      'pages/a.vue': "definePageMeta({ isPublic: true, areas: ['sharing'] }); text('share.title')",
    },
  ],
  [
    'the part that loads later',
    {
      'pages/a.vue': "withTexts(['sharing'], () => import('~/a/Dialog.vue'))",
      'a/Dialog.vue': "text('share.title')",
    },
  ],
  [
    'the page after its first picture',
    {
      'pages/a.vue': "definePageMeta({ laterAreas: ['sharing'] }); text('share.title')",
    },
  ],
  [
    'the page that another one leads to',
    {
      'pages/a.vue': "import('~/pages/b.vue')",
      'pages/b.vue': "definePageMeta({ areas: ['sharing'] }); text('share.title')",
    },
  ],
  ['the start', { 'app.vue': "text('common.close')" }],
])('SPR-02 AK5: with the area loaded by %s should report nothing', (_case, sources) => {
  expect(findUnloadedTexts(sources, tables)).toEqual([]);
});

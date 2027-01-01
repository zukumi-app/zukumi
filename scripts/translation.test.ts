import { expect, it } from 'vitest';
import { textsByKey, treeOf } from '../apps/web/i18n/text-tree.ts';
import {
  exportParts,
  keepShown,
  mergeTexts,
  pluralExamples,
  readLines,
} from './translation-exchange.ts';
import { findTranslationFindings } from './translation-findings.ts';
import { findMissingTerms, readTerms } from './translation-glossary.ts';
import { kindsOf, limitOf, placesOf } from './translation-places.ts';
import { isCurrent, unitsOf } from './translation-units.ts';
import { findSlips, visibleLength } from './translation-writing.ts';

const source = {
  common: { close: 'Close', light: 'Light', unread: '{count} note | {count} notes' },
  settings: { close: 'Close', soft: 'Light' },
  help: { steps: ['Open the board.', 'Write a note.'] },
};
const second = textsByKey({
  common: { close: 'Schließen', light: 'Hell', unread: '{count} Notiz | {count} Notizen' },
  settings: { close: 'Schließen', soft: 'Schwach' },
});
const texts = textsByKey(source);
const units = unitsOf(texts, second);
const codeOf = (key: string) => units.find(({ keys }) => keys.includes(key))?.code ?? 0;
const terms = readTerms(`
| English | Term | Stems |
| --- | --- | --- |
| note | nota | |
| hidden note | nota oculta | nota oculta, notas ocultas |
`);
const context = {
  language: 'es',
  second,
  places: new Map([['close', new Set(['button'] as const)]]),
  terms,
  promises: '| Occasion | Close | Schließen |',
};

it('SPR-01 AK2: with the same word in two senses should ask for each of them once', () => {
  expect(units.map(({ text, keys }) => [text, keys.length])).toEqual([
    ['Close', 2],
    ['Light', 1],
    ['Light', 1],
    ['{count} note | {count} notes', 1],
    ['Open the board.', 1],
    ['Write a note.', 1],
  ]);
  expect(new Set(units.map(({ code }) => code)).size).toBe(units.length);
});

it('SPR-01 AK2: with a further text should keep the numbers of the others', () => {
  const more = unitsOf(new Map([['common.first', 'New'], ...texts]), second);

  expect(more.slice(1)).toEqual(units);
});

it('SPR-01 AK2: with an export should say for each text where it stands', () => {
  const former = new Map([['common.light', 'Claro']]);

  const [part = ''] = exportParts(units, former, context);

  const lines = part.split('\n').filter((line) => !line.startsWith('#'));
  expect(lines).toEqual([
    `${String(codeOf('common.close'))}\tClose\tcommon.close +1; button; max 14; promise`,
    `${String(codeOf('common.light'))}\tLight\tcommon.light\tClaro`,
    `${String(codeOf('settings.soft'))}\tLight\tsettings.soft`,
    `${String(codeOf('common.unread'))}\t{count} note | {count} notes\tcommon.unread; plural`,
    `${String(codeOf('help.steps.0'))}\tOpen the board.\thelp.steps.0`,
    `${String(codeOf('help.steps.1'))}\tWrite a note.\thelp.steps.1`,
    '',
  ]);
});

it('SPR-01 AK2: with more texts than fit should divide them', () => {
  const many = Array.from({ length: 401 }, (_, index) => ({
    code: index,
    text: String(index),
    keys: ['common.close'],
  }));

  expect(exportParts(many, new Map(), context)).toHaveLength(2);
});

it('SPR-01 AK3: with Russian should show when it uses each form', () => {
  expect(pluralExamples('ru')).toBe(
    'one (1, 21, 31, 41) | few (2, 3, 4, 22) | many (0, 5, 6, 7) | other (1.5)',
  );
});

it('SPR-01 AK2: with an import should fill every place, and a single one by its key', () => {
  const lines = `# Remark\n${String(codeOf('common.close'))}\tCerrar\nsettings.close\tCierra\n`;

  expect(readLines(lines, units, 'es')).toEqual({
    translated: new Map([
      ['common.close', 'Cerrar'],
      ['settings.close', 'Cierra'],
    ]),
    finished: [codeOf('common.close')],
    findings: [],
  });
});

it('SPR-01 AK5: with "=" for a variant should keep its own text and take what it inherits everywhere else', () => {
  const inherited = new Map([
    ['common.close', 'Fechar'],
    ['settings.close', 'Encerrar'],
  ]);

  const own = new Map([['settings.close', 'Terminar']]);
  const given = `${String(codeOf('common.close'))}\t=\nx\tOutro`;

  const lines = keepShown(given, units, own, inherited);

  expect(lines).toBe('common.close\tFechar\nsettings.close\tTerminar\nx\tOutro');
});

it('SPR-01 AK2: with a variant that inherits a text again should drop its own one', () => {
  const inherited = new Map([
    ['close', 'Fechar'],
    ['light', 'Claro'],
  ]);
  const former = new Map([
    ['close', 'Encerrar'],
    ['light', 'Leve'],
  ]);

  const merged = mergeTexts(former, new Map([['close', 'Fechar']]), inherited);

  expect([...merged]).toEqual([['light', 'Leve']]);
});

it.each([
  ['an unknown number', '1\tCerrar', 'unknown'],
  ['a line given twice', 'common.close\tCerrar\ncommon.close\tCierra', 'given twice'],
  ['a further column', 'common.close\tCerrar\tClose', 'more than number and translation'],
  ['no translation', 'common.close', 'empty text'],
  ['too few plural forms', 'common.unread\t{count} nota | {count} notas', 'plural forms'],
  ['another placeholder', 'common.unread\t{n} nota | {n} de notas | {n} notas', 'placeholders'],
])('SPR-01 AK2: with %s should refuse the import', (_case, lines, finding) => {
  expect(readLines(lines, units, 'es').findings).toEqual([expect.stringContaining(finding)]);
});

it('SPR-01 AK2: with a changed English text should ask for it again', () => {
  const [unit = { code: 0, text: '', keys: [] }] = units;
  const known = { texts, codes: new Set([unit.code]) };

  expect(isCurrent(unit, known)).toBe(true);
  expect(isCurrent({ ...unit, code: 1 }, known)).toBe(false);
});

it('SPR-01 AK2: with a place that takes the words of another should ask for both again', () => {
  const known = { texts, codes: new Set(units.map(({ code }) => code)) };
  const moved = unitsOf(
    new Map([...texts, ['common.light', 'Close']]),
    new Map([...second, ['common.light', 'Schließen']]),
  );

  expect(moved.filter((unit) => !isCurrent(unit, known)).map(({ keys }) => keys)).toEqual([
    ['common.close', 'common.light', 'settings.close'],
  ]);
});

it('SPR-01 AK2: with some texts should keep the shape and order of the source', () => {
  const some = new Map([
    ['help.steps.1', 'Escribe una nota.'],
    ['common.light', 'Claro'],
    ['common.close', 'Cerrar'],
  ]);

  expect(JSON.stringify(treeOf(source, some))).toBe(
    '{"common":{"close":"Cerrar","light":"Claro"},"help":{"steps":[null,"Escribe una nota."]}}',
  );
});

it('SPR-01 AK2: with a check should name what is missing, surplus, outdated or too long', () => {
  const progress = {
    texts: new Map([
      ['common.close', 'Cerrar la ventana'],
      ['settings.close', 'Cerrar la ventana'],
      ['common.old', 'Viejo'],
      ['help.steps.1', 'Escribe un texto.'],
    ]),
    codes: new Set([codeOf('help.steps.1')]),
  };

  expect(findTranslationFindings(texts, units, progress, context).findings).toEqual([
    'common.old: surplus',
    '4 texts are missing, an export lists them',
    'common.close: the English text has changed',
    'common.close: 17 letters, but there is room for 14 – Cerrar la ventana',
    'help.steps.1: "note" is called "nota" – Escribe un texto.',
  ]);
});

it('SPR-01 AK2: with a form for nothing at all should not ask for the mark of the source', () => {
  const key = 'board.waiting';
  const question = new Map([[key, 'One waits. Open it? | {count} wait. Open them?']]);
  const check = (rest: string): readonly string[] =>
    findTranslationFindings(
      question,
      unitsOf(question, question),
      { texts: new Map([[key, `لا شيء. | ${rest}`]]), codes: null },
      { ...context, language: 'ar', terms: [] },
    ).findings;

  expect(check(Array.from({ length: 5 }, () => '{count}؟').join(' | '))).toEqual([]);
  expect(check(Array.from({ length: 5 }, () => '{count}.').join(' | '))).toEqual([
    expect.stringContaining('ends with another mark'),
  ]);
});

it.each([
  ['board.keys.shift', []],
  ['boardParts.commandWords.shift', []],
  ['board.menu.shift', ['board.menu.shift: still in English – Shift']],
])(
  'SPR-01 AK2: with English words at %s should accept them only where they belong',
  (key, findings) => {
    const shift = new Map([[key, 'Shift']]);
    const progress = { texts: shift, codes: null };

    expect(
      findTranslationFindings(shift, unitsOf(shift, shift), progress, {
        ...context,
        language: 'hi',
      }).findings,
    ).toEqual(findings);
  },
);

it.each([
  ['a hidden note', 'una nota oculta', []],
  ['hidden notes', 'notas', ['"hidden note" is called "nota oculta" or "notas ocultas"']],
  ['Notes', 'Las notas', []],
  ['Share {note}', 'Compartir {note}', []],
])('SPR-07 AK1: with "%s" as "%s" should compare the longest term', (english, text, findings) => {
  expect(findMissingTerms(english, text, terms)).toEqual(findings);
});

it.each([
  ["<h2>{{ text('a.b') }}</h2>", ['title']],
  ['<UButton :aria-label="text(\'a.b\')" />', ['read aloud']],
  [`<ToolButton>{{ text(\`a.\${name}\`) }}</ToolButton>`, ['button']],
  ['<BarButton :label="text(\'a.b\')" />', ['tooltip']],
  ['<button v-tip="{ text: text(\'a.b\') }" />', ['tooltip']],
  ["<p>{{ text('a.b') }}</p>", []],
])('SPR-01 AK2: with %s should know the place', (tag, kinds) => {
  expect(kindsOf(['area.a.b'], placesOf([`\n<template>${tag}</template>`]))).toEqual(kinds);
});

it.each([
  ['Close', 'Schließen', 14],
  ['Off', 'Lieber ausgeschaltet', 20],
  ['Sign in again', '', 24],
])('SPR-01 AK2: with a button "%s" should allow a longer text', (text, german, limit) => {
  expect(limitOf(text, german, ['button'])).toBe(limit);
});

it.each([
  ['Guardar', 7],
  ['保存', 4],
  ['हिन्दी', 2],
])('SPR-01 AK2: with "%s" should count what is visible', (text, length) => {
  expect(visibleLength(text)).toBe(length);
});

it.each([
  ['de', 'Read “this”.', 'Lesen Sie „das“.'],
  ['fr', 'Really?', 'Vraiment\u{202f}?'],
  ['fr', 'Open “{name}”.', 'Ouvrir «\u{a0}{name}\u{a0}».'],
  ['pt-PT', 'Read “this ‘one’”.', 'Leia “este ‘aqui’”.'],
  ['ar', 'Connect to …', 'توصيل بـ…'],
  ['ar', 'Open the board?', 'هل تريد فتح اللوحة؟'],
  ['hi', 'Open the board.', 'बोर्ड खोलें।'],
  ['ja', 'Exported as PDF.', 'PDFとして書き出しました。'],
  ['ru', 'Follow {name}', 'Следовать за {name}'],
  ['zh-Hans', 'Write to a@example.org.', '请写信至 a@example.org。'],
])('SPR-01 AK2: with a clean text in %s should find nothing', (language, english, text) => {
  expect(findSlips(english, text, language)).toEqual([]);
});

it.each([
  ['es', 'Open.', 'Abrir', 'ends with another mark'],
  ['es', 'Open', 'Abrir  ya', 'two spaces'],
  ['es', 'Open', 'Аbrir', 'not written in this language'],
  ['pt-PT', 'Open “this”', 'Abrir „isto”', 'is not used here'],
  ['de', 'Open “this”', 'Öffne “das“', 'is not used here'],
  ['fr', 'Really?', 'Vraiment ?', 'keeps a mark with its word'],
  ['it', 'Open: now', 'Apri : ora', 'space before a mark'],
  ['ja', 'Open board', 'ボード を開く', 'space between words'],
  ['ru', 'Close', 'Close', 'still in English'],
  ['ru', 'Open the board', 'Открыть board', '"board" is not written'],
  ['hi', 'Close', 'إغلاق', 'not written in this language'],
])('SPR-01 AK2: with a slip in %s should name it', (language, english, text, finding) => {
  expect(findSlips(english, text, language)).toEqual([expect.stringContaining(finding)]);
});

import { expect, it } from 'vitest';
import { findDeviationFaults, findStraySpellings, findUntranslated } from './language-findings.ts';

const source = new Map([
  ['save', 'Save'],
  ['name', 'Name'],
  ['joined', '{name}: {count}'],
  ['notes', '{count} note | {count} notes'],
]);

it('SPR-01 AK2: with English words left should name them, unless they are allowed', () => {
  expect(findUntranslated(source, source, ['Name', '{count} note | {count} notes'])).toEqual([
    '"save" is still in English: Save',
  ]);
});

it.each([
  'organization',
  'Customize',
  'analyzed',
  'color',
  'favorites',
  'centered',
  'canceled',
  'email',
])('with the stray spelling "%s" in the source should name it', (word) => {
  const texts = new Map([['hint', `Here is ${word} in a text.`]]);

  expect(findStraySpellings(texts)).toEqual([`"hint" is spelled differently elsewhere: ${word}`]);
});

it('with British spelling, sizes and placeholders in the source should find nothing', () => {
  const texts = new Map([
    ['hint', 'Customise the colour, resize it or choose another size. You win a prize.'],
    ['note', 'Note, {color}: {text}. Labels: {labels}, labelled and cancelled by e-mail'],
    ['own', 'Zukumi is open source under the Apache License 2.0.'],
  ]);

  expect(findStraySpellings(texts)).toEqual([]);
});

const inherited = new Map([
  ['save', 'Salvar'],
  ['notes', '{count} nota | {count} de notas | {count} notas'],
]);

it('SPR-01 AK5: with a variant that only names what differs should find nothing', () => {
  const texts = new Map([['save', 'Guardar']]);

  expect(findDeviationFaults(source, inherited, { code: 'pt-PT', texts })).toEqual([]);
});

it.each([
  ['an unknown key', 'old', 'Velho', 'surplus key "old"'],
  ['an empty text', 'save', '', 'empty text "save"'],
  ['the inherited text', 'save', 'Salvar', '"save" says the same as without it'],
  ['another placeholder', 'joined', '{nome}: {count}', 'different placeholders in "joined"'],
  [
    'too few forms',
    'notes',
    '{count} nota | {count} notas',
    'wrong number of plural forms in "notes"',
  ],
])('SPR-01 AK5: with %s in a variant should report it', (_case, key, text, finding) => {
  const texts = new Map([[key, text]]);

  expect(findDeviationFaults(source, inherited, { code: 'pt-PT', texts })).toEqual([
    `pt-PT: ${finding}`,
  ]);
});

import { expect, it } from 'vitest';
import { heritageOf, inheritedTexts, isVariant } from './inheritance';
import { broaderCodes } from './language-codes';

it.each([
  ['de', []],
  ['de-AT', ['de']],
  ['zh-Hans', ['zh']],
  ['de-DE-x-by', ['de-DE', 'de']],
])('SPR-01 AK5: with "%s" should name the broader codes', (code, broader) => {
  expect(broaderCodes(code)).toEqual(broader);
});

it.each([
  ['the source', 'en', [], false],
  ['a main language', 'de', ['en'], false],
  ['a script without a broader language', 'zh-Hans', ['en'], false],
  ['a variant', 'pt-PT', ['pt', 'en'], true],
  ['a region below a country', 'de-DE-x-by', ['de', 'en'], true],
  ['a variant of the source', 'en-US', ['en'], true],
])('SPR-01 AK5: with %s should inherit from what exists', (_case, code, heritage, variant) => {
  expect(heritageOf(code)).toEqual(heritage);
  expect(isVariant(code)).toBe(variant);
});

it('SPR-01 AK5: with a text in several languages should take the most special one', () => {
  const texts = inheritedTexts([
    { code: 'pt-PT', texts: new Map([['save', 'Guardar']]) },
    {
      code: 'pt',
      texts: new Map([
        ['save', 'Salvar'],
        ['close', 'Fechar'],
      ]),
    },
    {
      code: 'en',
      texts: new Map([
        ['save', 'Save'],
        ['close', 'Close'],
        ['new', 'New'],
      ]),
    },
  ]);

  expect(Object.fromEntries(texts)).toEqual({ save: 'Guardar', close: 'Fechar', new: 'New' });
});

it.each([
  ['ru', 'note | notes | notes | notes'],
  ['ja', 'notes'],
  ['de', 'note | notes'],
])(
  'SPR-01 AK3: with plural forms inherited in %s should have a text for each of its own',
  (code, text) => {
    const texts = inheritedTexts([
      { code, texts: new Map() },
      { code: 'en', texts: new Map([['notes', 'note | notes']]) },
    ]);

    expect(texts.get('notes')).toBe(text);
  },
);

import { expect, it } from 'vitest';
import { languages } from './languages';
import { pluralForms, pluralRule, pluralRules } from './plural-forms';

it.each([
  ['en', ['one', 'other'], [1, 0, 1, 1]],
  ['fr', ['one', 'many', 'other'], [0, 0, 2, 2]],
  ['pl', ['one', 'few', 'many', 'other'], [2, 0, 1, 2]],
  ['ja', ['other'], [0, 0, 0, 0]],
  // Brazil counts nothing like one, Portugal does not.
  ['pt', ['one', 'many', 'other'], [0, 0, 2, 2]],
  ['pt-PT', ['one', 'many', 'other'], [2, 0, 2, 2]],
  ['de-DE-x-by', ['one', 'other'], [1, 0, 1, 1]],
])(
  'SPR-01 AK3, AK5: with %s should choose among its own forms',
  (language, forms, [none, one, two, five]) => {
    const rule = pluralRule(language);

    expect(pluralForms(language)).toEqual(forms);
    expect([0, 1, 2, 5].map(rule)).toEqual([none, one, two, five]);
  },
);

it('SPR-01 AK5: with every offered language should have a rule', () => {
  expect(Object.keys(pluralRules)).toEqual(languages.map(({ code }) => code));
});

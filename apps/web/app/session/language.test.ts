import { expect, it } from 'vitest';
import { languageFor } from './language';

it.each([
  ['a choice', 'en', ['de-DE'], 'en'],
  ['no choice', null, ['de-AT', 'en'], 'de'],
  ['a first language that is not offered', null, ['fr-FR', 'de'], 'de'],
  ['no offered language', null, ['fr', 'it'], 'en'],
  ['a browser that names none', null, [], 'en'],
  ['no offered language in an organization with one', null, ['fr'], 'de', 'de'],
  ['an offered language before that of the organization', null, ['en-GB'], 'en', 'de'],
] as const)(
  'SPR-02 AK1: with %s should pick the first that applies',
  (_case, chosen, browser, expected, organization?: 'de') => {
    expect(languageFor(chosen, browser, organization)).toBe(expected);
  },
);

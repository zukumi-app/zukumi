import type { Language } from '@zukumi/model';
import { expect, it } from 'vitest';
import { languageFor } from './language';

interface Wishes {
  readonly chosen: Language | null;
  readonly browser: readonly string[];
  readonly organization?: Language;
}

it.each<[string, Wishes, Language]>([
  ['a choice', { chosen: 'en', browser: ['de-DE'] }, 'en'],
  ['no choice', { chosen: null, browser: ['de-AT', 'en'] }, 'de'],
  ['a first language that is not offered', { chosen: null, browser: ['fr-FR', 'de'] }, 'de'],
  ['no offered language', { chosen: null, browser: ['fr', 'it'] }, 'en'],
  ['a browser that names none', { chosen: null, browser: [] }, 'en'],
  [
    'no offered language in an organization with one',
    { chosen: null, browser: ['fr'], organization: 'de' },
    'de',
  ],
  [
    'an offered language before that of the organization',
    { chosen: null, browser: ['en-GB'], organization: 'de' },
    'en',
  ],
])(
  'SPR-02 AK1: with %s should pick the first that applies',
  (_case, { chosen, browser, organization }, expected) => {
    expect(languageFor(chosen, browser, organization)).toBe(expected);
  },
);

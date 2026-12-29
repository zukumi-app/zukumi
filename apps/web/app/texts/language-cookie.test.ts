import { expect, it } from 'vitest';
import { languageCookie, languageIn } from './language-cookie';

it.each([
  ['no cookie', '', null],
  ['another cookie', 'other-zukumi-language=de; theme=x', null],
  ['the language among others', 'theme=x; zukumi-shown-language=de; other=y', 'de'],
  ['only a language from before the update', 'theme=x; zukumi-language=de', 'de'],
  ['another language since the update', 'zukumi-language=en; zukumi-shown-language=de', 'de'],
])('SPR-02 AK2: with %s should find what the device remembers', (_case, cookies, language) => {
  expect(languageIn(cookies)).toBe(language);
});

it('SPR-02 AK2: with a language kept should find it again', () => {
  expect(languageIn(languageCookie('de').split('; ')[0] ?? '')).toBe('de');
});

it('SPR-02 AK1: with a language kept should leave the one from before the update to accounts that still await theirs', () => {
  expect(languageCookie('de')).not.toMatch(/^zukumi-language=/);
});

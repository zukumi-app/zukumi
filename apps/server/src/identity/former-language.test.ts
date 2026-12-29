import { expect, it } from 'vitest';
import { rememberedLanguage } from './former-language.ts';

it.each([
  ['no cookie', undefined, null],
  ['only other cookies', 'theme=dark; other-zukumi-language=de', null],
  ['a language that is not offered', 'zukumi-language=xx', null],
  ['an empty value', 'zukumi-language=', null],
  ['what somebody else has chosen since', 'zukumi-shown-language=de', null],
  ['a language among others', 'theme=dark; zukumi-language=de; other=1', 'de'],
])('SPR-02 AK1: with %s should find what the device remembers', (_case, cookies, language) => {
  expect(rememberedLanguage(cookies)).toBe(language);
});

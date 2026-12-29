import { expect, it } from 'vitest';
import { describeLanguage, directionFor, formatsFor, languages } from './languages';

it('SPR-01 AK5: with a further code in the list should know its name and its formats', () => {
  expect(describeLanguage('nl')).toEqual({ code: 'nl', name: 'Nederlands', formats: 'nl' });
});

it('SPR-02 AK2: with a language that writes its name small should still begin it large', () => {
  expect(describeLanguage('fr').name).toBe('Français');
});

it.each([
  ['pt', 'Português'],
  ['pt-PT', 'Português (Portugal)'],
  ['de-AT', 'Deutsch (Österreich)'],
  ['de-DE-x-by', 'Deutsch (Deutschland, BY)'],
])('SPR-01 AK5: with the variant "%s" should tell it from the others by its name', (code, name) => {
  expect(describeLanguage(code).name).toBe(name);
});

it.each([
  ['pt', '1.234.567,5'],
  ['pt-PT', '1 234 567,5'],
  ['de-DE-x-by', '1.234.567,5'],
  ['de-AT', '1 234 567,5'],
])('SPR-05 AK1: with "%s" should use the formats of that very code', (code, shown) => {
  expect(new Intl.NumberFormat(formatsFor(code)).format(1_234_567.5).replaceAll(/\s/g, ' ')).toBe(
    shown,
  );
});

it('SPR-05 AK1: with the offered languages should use their own formats, and British ones for English', () => {
  const day = new Date(2026, 11, 3);

  const shown = languages.map(({ name, formats }) => [
    name,
    // Arabic puts marks for the direction between the numbers.
    new Intl.DateTimeFormat(formats).format(day).replaceAll(/\p{Cf}/gu, ''),
  ]);

  expect(shown).toEqual([
    ['English', '03/12/2026'],
    ['Deutsch', '3.12.2026'],
    ['Español', '3/12/2026'],
    ['Français', '03/12/2026'],
    ['Italiano', '03/12/2026'],
    ['Português', '03/12/2026'],
    ['Русский', '03.12.2026'],
    ['العربية', '3/12/2026'],
    ['हिन्दी', '3/12/2026'],
    ['中文（简体）', '2026/12/3'],
    ['日本語', '2026/12/3'],
  ]);
});

it.each([
  ['en', 'ltr'],
  ['ar', 'rtl'],
  ['ar-EG', 'rtl'],
  ['zh-Hans', 'ltr'],
])('with %s should run from the side of its script', (code, direction) => {
  expect(directionFor(code)).toBe(direction);
});

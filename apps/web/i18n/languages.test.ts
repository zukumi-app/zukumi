import { expect, it } from 'vitest';
import { describeLanguage, languages } from './languages';

it('SPR-01 AK5: with a further code in the list should know its name and its formats', () => {
  expect(describeLanguage('nl')).toEqual({ code: 'nl', name: 'Nederlands', formats: 'nl' });
});

it('SPR-02 AK2: with a language that writes its name small should still begin it large', () => {
  expect(describeLanguage('fr').name).toBe('Français');
});

it('SPR-05 AK1: with the offered languages should use British and German formats', () => {
  const day = new Date(2026, 11, 3);

  const shown = languages.map(({ name, formats }) => [
    name,
    new Intl.DateTimeFormat(formats).format(day),
  ]);

  expect(shown).toEqual([
    ['English', '03/12/2026'],
    ['Deutsch', '3.12.2026'],
  ]);
});

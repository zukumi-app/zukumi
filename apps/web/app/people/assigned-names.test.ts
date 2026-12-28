import { expect, it, vi } from 'vitest';
import deTexts from '../../i18n/locales/de.json';
import enTexts from '../../i18n/locales/en.json';
import { usePersonName } from './use-person-name';

const { common: german } = deTexts;
const { common: english } = enTexts;

/** The text of a key as the page shows it, without values to fill in. */
function textIn(table: object): (key: string) => string {
  return (key) =>
    String(
      key
        .split('.')
        .reduce<unknown>(
          (part, name): unknown =>
            typeof part === 'object' && part !== null ? Reflect.get(part, name) : undefined,
          table,
        ),
    );
}

it.each([
  ['German', german, ['Ehemaliges Mitglied', 'Gast', 'Import']],
  ['English', english, ['Former member', 'Guest', 'Import']],
])('SPR-04 AK1: with codes from the server should name them in %s', (_language, table, names) => {
  const text = textIn(table);
  vi.stubGlobal('useText', () => text);
  const nameOf = usePersonName();

  const shown = [
    nameOf({ name: null, label: 'former_member' }),
    nameOf({ name: null, label: 'former_guest' }),
    text('people.imported'),
  ];

  vi.unstubAllGlobals();
  expect(shown).toEqual(names);
});

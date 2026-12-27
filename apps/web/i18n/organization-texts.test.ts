import { settingNames } from '@zukumi/model';
import { expect, it } from 'vitest';
import german from './locales/de/administration.json';
import english from './locales/en/administration.json';

const tables = [
  ['English', english],
  ['German', german],
] as const;

/** Names like "quotas.boardObjects" lead to a table within the table. */
function textsOf(table: object, name: string): unknown {
  return name.split('.').reduce<unknown>((found, key) => Reflect.get(Object(found), key), table);
}

it.each(
  tables.flatMap(([language, { administration }]) =>
    settingNames.map((name) => [name, language, administration.settings] as const),
  ),
)('VWC-02 AK2: with the setting %s in %s should explain what follows', (name, _language, table) => {
  // A whole sentence, not only another name for the setting.
  expect(textsOf(table, name)).toMatchObject({
    label: expect.stringMatching(/./),
    hint: expect.stringMatching(/^\p{Lu}.{15,}\.$/u),
  });
});

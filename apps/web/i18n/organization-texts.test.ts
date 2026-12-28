import { settingNames } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import deTexts from './locales/de.json';
import enTexts from './locales/en.json';

const { administration: german } = deTexts;
const { administration: english } = enTexts;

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
  const label: unknown = expect.stringMatching(/./);
  // A whole sentence, not only another name for the setting.
  const hint: unknown = expect.stringMatching(/^\p{Lu}.{15,}\.$/u);
  expect(textsOf(table, name)).toMatchObject({
    label,
    hint,
  });
});

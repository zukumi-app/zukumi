import { settingKeys, settings } from '@zukumi/model';
import { expect, it } from 'vitest';
import german from './locales/de/settings.json';
import english from './locales/en/settings.json';

const tables = [
  ['English', english],
  ['German', german],
] as const;
const everySetting = tables.flatMap(([language, table]) =>
  settingKeys.map((key) => [key, language, table.settings] as const),
);

it.each(everySetting)(
  'PER-07 AK1: with the setting %s in %s should have words',
  (key, _, texts) => {
    expect(texts[key]).toMatchObject({
      label: expect.stringMatching(/./),
      hint: expect.stringMatching(/./),
      keywords: expect.stringMatching(/./),
    });
  },
);

it.each(everySetting)(
  'PER-07 AK1: with the choices of %s in %s should name each of them',
  (key, _, texts) => {
    const setting = settings[key];
    const named: object = texts[key];

    const values = setting.control === 'choice' ? { options: [...setting.values] } : {};

    expect('options' in named ? { options: Object.keys(named.options as object) } : {}).toEqual(
      values,
    );
  },
);

import { sealedSettings, settingKeys, settings } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { findSettings } from '../app/settings/setting-list';
import deTexts from './locales/de.json';
import enTexts from './locales/en.json';

const { overview: germanStart, settings: german } = deTexts;
const { overview: englishStart, settings: english } = enTexts;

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
    const words: unknown = expect.stringMatching(/./);
    expect(texts[key]).toMatchObject({ label: words, hint: words, keywords: words });
  },
);

it.each(everySetting)(
  'PER-07 AK1: with the choices of %s in %s should name each of them',
  (key, _, texts) => {
    const setting = settings[key];
    const named: object = texts[key];

    const values = setting.control === 'choice' ? { options: [...setting.values] } : {};

    const options = 'options' in named ? named.options : undefined;
    const isNamed = typeof options === 'object' && options !== null;
    expect(isNamed ? { options: Object.keys(options) } : {}).toEqual(values);
  },
);

it.each([
  ['English', englishStart, english],
  ['German', germanStart, german],
])(
  'BAR-09 AK4: with the hint followed in %s should find every setting for accessibility',
  (_language, start, { settings: texts }) => {
    const found = findSettings(start.settingsHint.open, (key) => [
      texts[key].label,
      texts[key].hint,
      texts[key].keywords,
    ]);

    expect(found).toEqual(expect.arrayContaining(sealedSettings));
  },
);

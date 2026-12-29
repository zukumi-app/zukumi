import { expect, it } from 'vitest';
import { languageSchema } from './base.ts';
import { compareNames } from './name-order.ts';

const names = [
  'Zoe',
  'Ödön',
  'Łódź',
  'Board 10',
  'Ärger',
  'Board 9',
  'Ann-Marie',
  'straße',
  'Arbeit',
  'Strasse',
  'éclair',
  'Eclair',
  'Ann Marie',
  'O’Neil',
];

// Chinese puts "éclair" before "Eclair".
it.each(languageSchema.options.filter((language) => language !== 'zh-Hans'))(
  'SPR-05 AK2: with names sorted by the rules of "%s" should have the same order as on the server',
  (language) => {
    const { compare } = new Intl.Collator(language, { numeric: true });

    expect(names.toSorted(compareNames)).toEqual(names.toSorted(compare));
  },
);

it('SPR-05 AK2: with numbers and umlauts in names should count and place them as people do', () => {
  expect(['Zoe', 'Board 10', 'Ärger', 'Board 9', 'Arbeit'].toSorted(compareNames)).toEqual([
    'Arbeit',
    'Ärger',
    'Board 9',
    'Board 10',
    'Zoe',
  ]);
});

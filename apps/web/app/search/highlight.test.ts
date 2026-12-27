import { expect, it } from 'vitest';
import { highlight } from './highlight';

const matchesIn = (text: string, search: string) =>
  highlight(text, search).flatMap((part) => (part.isMatch ? [part.text] : []));

it('SVE-02 AK1: with several matches should mark each and keep the whole text', () => {
  expect(highlight('Idea for ideas', 'idea')).toEqual([
    { text: 'Idea', isMatch: true },
    { text: ' for ', isMatch: false },
    { text: 'idea', isMatch: true },
    { text: 's', isMatch: false },
  ]);
});

it.each([
  ['Über uns', 'uber', ['Über']],
  ['Große Straße', 'STRASSE', ['Straße']],
  ['Straße', 'as', ['aß']],
  ['Straße', 's', ['S', 'ß']],
  ['👩‍🚀 Caf\u0065\u0301', 'cafe', ['Caf\u0065\u0301']],
])('SPR-05 AK3: with "%s" should find "%s" as people would', (text, search, expected) => {
  expect(matchesIn(text, search)).toEqual(expected);
});

it('SVE-02 AK1: with no match should leave the text in one part', () => {
  expect(highlight('Ideas', 'plan')).toEqual([{ text: 'Ideas', isMatch: false }]);
});

it('with nothing searched should mark nothing', () => {
  expect(matchesIn('Ideas', ' ')).toEqual([]);
});

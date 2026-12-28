import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { foldText } from './fold-text.ts';

const seed = 20_261_223;
/** Includes composed and separate accents, sharp s, a ligature, Hangul and emoji. */
const text = fc
  .array(
    fc.oneof(
      fc.constantFrom(
        'ä',
        'a\u0308',
        'ß',
        'ẞ',
        'İ',
        'é',
        'Ç',
        'ﬁ',
        '한',
        '👩\u200D🚀',
        '\u0301',
        ' ',
      ),
      fc.string({ unit: 'binary', maxLength: 3 }),
    ),
    { maxLength: 40 },
  )
  .map((parts) => parts.join(''));

/** The original characters that a search text covers. */
function found(original: string, search: string): string {
  const { folded, originAt } = foldText(original);
  const { folded: wanted } = foldText(search);
  const start = folded.indexOf(wanted);
  return original.slice(originAt(start), originAt(start + wanted.length));
}

it('SPR-05 AK3: with capitals should fold to lower case', () => {
  expect(foldText('NOTIZ').folded).toBe('notiz');
});

it('SPR-05 AK3: with "Strasse" should find "Straße"', () => {
  expect(found('Die Straße dort', 'Strasse')).toBe('Straße');
});

it('SPR-05 AK3: with "Ubersicht" should find "Übersicht"', () => {
  expect(found('Neue Übersicht!', 'Ubersicht')).toBe('Übersicht');
});

it('SPR-05 AK3: with a separate accent should cover the accent as well', () => {
  expect(found('Cafe\u0301 zu', 'café')).toBe('Cafe\u0301');
});

it('SPR-05 AK3: with emoji before the hit should count UTF-16 units', () => {
  const { folded, originAt } = foldText('👩\u200D🚀 Ä');

  expect(originAt(folded.indexOf('a'))).toBe(6);
});

it('with the end of the folded text should lead to the end of the original', () => {
  const { folded, originAt } = foldText('Größe\u0301');

  expect(originAt(folded.length)).toBe(6);
});

it('with an empty text should fold to an empty text', () => {
  expect(foldText('').folded).toBe('');
});

it('SPR-05 AK3: with any text should lead every position to the character it comes from', async () => {
  await fc.assert(
    fc.property(text, (original) => {
      const { folded, originAt } = foldText(original);
      const origins = Array.from({ length: folded.length }, (_, index) => originAt(index));
      const characters = [...new Set(origins)].map((start) =>
        String.fromCodePoint(original.codePointAt(start) ?? 0),
      );
      expect(origins).toEqual(origins.toSorted((a, b) => a - b));
      expect(characters.map((character) => foldText(character).folded).join('')).toBe(folded);
    }),
    { seed, numRuns: 1_000 },
  );
});

it('with any text should fold a folded text to itself', async () => {
  await fc.assert(
    fc.property(text, (original) => {
      const { folded } = foldText(original);
      expect(foldText(folded).folded).toBe(folded);
    }),
    { seed, numRuns: 1_000 },
  );
});

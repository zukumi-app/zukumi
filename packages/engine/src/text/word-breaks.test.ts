import { describe, expect, it } from 'vitest';
import type { Language } from '@zukumi/model';
import { createWordSplitter, loadHyphenate } from './word-breaks.ts';

/** The word with "-" at every good break and "|" at every joint. */
async function marked(word: string, language: Language = 'de'): Promise<string> {
  const split = createWordSplitter(language, await loadHyphenate(language));
  let start = 0;
  const good = split(word).filter(({ poor }) => !poor);
  const parts = good.map(({ offset, joint }) => {
    const part = word.slice(start, offset) + (joint ? '|' : '-');
    start = offset;
    return part;
  });
  return parts.join('') + word.slice(start);
}

describe('word breaks', () => {
  it('NOT-04 AK3: with a compound of prefixed words should find the joints', async () => {
    const result = await marked('Haftpflichtversicherungsbescheinigung');

    expect(result).toBe('Haft-pflicht|versi-che-rungs|beschei-ni-gung');
  });

  it('NOT-04 AK3: with a linking s should find the joint after it', async () => {
    const result = await marked('Arbeitsplatz');

    expect(result).toBe('Ar-beits|platz');
  });

  it('with an ending that looks like a prefix should allow the break after it', async () => {
    const result = await marked('Nutzerkonto');

    expect(result).toBe('Nut-zer-kon-to');
  });

  it('with an unstressed prefix at the start should not separate it', async () => {
    const result = await marked('Verantwortung');

    expect(result).toBe('Verant-wor-tung');
  });

  it('with an unstressed prefix should name the break after it as a poor one', async () => {
    const split = createWordSplitter('de', await loadHyphenate('de'));

    const poor = split('Entscheidung').filter((place) => place.poor);

    expect(poor).toEqual([{ offset: 3, joint: false, poor: true }]);
  });

  it('NOT-04 AK4: with an English board should use English patterns without joints', async () => {
    const result = await marked('collaboration', 'en');

    expect(result).toBe('col-lab-o-ra-tion');
  });

  it('with decomposed umlauts should break at the same letters', async () => {
    const result = await marked('Übergrößen'.normalize('NFD'));

    expect(result.normalize('NFC')).toBe(await marked('Übergrößen'));
  });

  it('SPR-03 AK2: with a language without patterns should not divide words', () => {
    const split = createWordSplitter('de', null);

    expect(split('Haftpflichtversicherung')).toEqual([]);
  });

  it('SPR-03 AK2, SPR-01 AK5: with a language without patterns should not separate words', async () => {
    const further = 'nl' as Language;

    const result = await marked('Verantwoordelijkheid', further);

    expect(result).toBe('Verantwoordelijkheid');
  });
});

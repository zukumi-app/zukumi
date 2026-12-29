import type { Mark, Paragraph, ParagraphAttrs } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { containsItalic, styledParagraphs } from './styled.ts';

function paragraph(attrs: ParagraphAttrs | null, ...parts: [string, ...Mark[]][]): Paragraph {
  return {
    type: 'paragraph',
    ...(attrs !== null && { attrs }),
    content: parts.map(([text, ...marks]) => ({ type: 'text', text, marks })),
  };
}

const plain = { face: 'regular', color: null, underline: false, strike: false, href: null };

describe('runs', () => {
  it('OBJ-01 AK3: with overlapping marks should keep every look with its characters', () => {
    const [styled] = styledParagraphs({
      type: 'doc',
      content: [
        paragraph(
          null,
          ['Bitte ', { type: 'bold' }],
          ['Leim', { type: 'bold' }, { type: 'italic' }, { type: 'underline' }],
          [' holen', { type: 'color', attrs: { color: 'brick' } }, { type: 'strike' }],
          ['!', { type: 'link', attrs: { href: 'https://example.org/' } }],
        ),
      ],
    });

    expect(styled?.text).toBe('Bitte Leim holen!');
    expect(styled?.runs).toEqual([
      { ...plain, start: 0, end: 6, face: 'bold' },
      { ...plain, start: 6, end: 10, face: 'bold_italic', underline: true },
      { ...plain, start: 10, end: 16, color: 'brick', strike: true },
      { ...plain, start: 16, end: 17, href: 'https://example.org/' },
    ]);
  });

  it('OBJ-01 AK3: with neighbours that look the same should join them', () => {
    const [styled] = styledParagraphs({
      type: 'doc',
      content: [paragraph(null, ['Holz', { type: 'bold' }], ['leim', { type: 'bold' }])],
    });

    expect(styled?.runs).toEqual([{ ...plain, start: 0, end: 8, face: 'bold' }]);
  });

  it('with an empty paragraph should have no runs', () => {
    expect(styledParagraphs({ type: 'doc', content: [{ type: 'paragraph' }] })).toEqual([
      { text: '', runs: [], list: null, direction: null, number: null },
    ]);
  });
});

it.each([
  ['bold letters', { type: 'bold' }, false],
  ['italic letters', { type: 'italic' }, true],
] as const)(
  'OBJ-01 AK3: with %s in a field should know whether some are italic',
  (...[, mark, is]) => {
    const field = (...marks: Mark[]) => ({
      content: { type: 'doc' as const, content: [paragraph(null, ['Holz ', ...marks])] },
    });

    expect(containsItalic({ text: field(), 'caption/a': field(mark) })).toBe(is);
  },
);

describe('numbered lists', () => {
  const numbersOf = (...lists: (readonly [ParagraphAttrs['list'], number] | null)[]) =>
    styledParagraphs({
      type: 'doc',
      content: lists.map((entry) =>
        paragraph(entry === null ? null : { list: entry[0], level: entry[1] }, ['Regal']),
      ),
    }).map(({ number }) => number);

  it('OBJ-01 AK3: with deeper entries between should count every level for itself', () => {
    expect(
      numbersOf(['number', 0], ['number', 1], ['number', 1], ['number', 0], ['number', 1]),
    ).toEqual([1, 1, 2, 2, 1]);
  });

  it('OBJ-01 AK3: with a paragraph outside the list should start anew', () => {
    expect(numbersOf(['number', 0], ['number', 0], null, ['number', 0])).toEqual([1, 2, null, 1]);
  });

  it('OBJ-01 AK3: with bullets between should start anew only if they are on the same level', () => {
    expect(numbersOf(['number', 0], ['bullet', 1], ['number', 0])).toEqual([1, null, 2]);
    expect(numbersOf(['number', 0], ['bullet', 0], ['number', 0])).toEqual([1, null, 1]);
  });
});

import { describe, expect, it } from 'vitest';
import { testMeasure } from '../test-support.ts';
import { fixedSize, layoutText, type TextAlign } from './layout.ts';
import type { TextMeasure } from './measure.ts';
import { rangeRects } from './range-rects.ts';
import { plainParagraph, styledParagraphs } from './styled.ts';

/** Characters are 5 wide, lines 13 high. */
function rectsOf(
  paragraphs: readonly string[],
  [paragraph, start, end]: readonly [number, number, number],
  { width = 100, align = 'start' }: { width?: number; align?: TextAlign } = {},
): number[][] {
  const box = { width, height: null, align, attempts: fixedSize(10) };
  const layout = layoutText(paragraphs.map(plainParagraph), box, testMeasure, () => []);
  return rangeRects(
    { paragraphs, layout, boxWidth: width },
    { paragraph, start, end },
    testMeasure,
  ).map(({ x, y, width: across, height }) => [x, y, across, height]);
}

describe('places of characters', () => {
  it('SVE-01 AK2: with a word within a line should surround only the word', () => {
    expect(rectsOf(['Holz und Leim'], [0, 5, 8])).toEqual([[25, 0, 15, 13]]);
  });

  it('SVE-01 AK2: with a centred line should count its distance from the edge', () => {
    expect(rectsOf(['Holz'], [0, 0, 4], { align: 'center' })).toEqual([[40, 0, 20, 13]]);
  });

  it('SVE-01 AK2: with words on two lines should surround the part on each', () => {
    expect(rectsOf(['Holz und Leim'], [0, 5, 13], { width: 45 })).toEqual([
      [25, 0, 15, 13],
      [0, 13, 20, 13],
    ]);
  });

  it('SVE-01 AK2: with a later paragraph should find its lines', () => {
    expect(rectsOf(['Holz', '', 'Leim'], [2, 1, 3])).toEqual([[5, 26, 10, 13]]);
  });

  it('SVE-01 AK2: with a picture ahead should count the room it takes', () => {
    expect(rectsOf(['🎉 Leim'], [0, 3, 7])).toEqual([[17.5, 0, 20, 13]]);
  });

  it('SVE-01 AK2: with bold words in a list should count their width and the indent', () => {
    const wideBold: TextMeasure = {
      ...testMeasure,
      width: (text, fontSize, face) =>
        testMeasure.width(text, fontSize, face) * (face === 'bold' ? 2 : 1),
    };
    const paragraphs = styledParagraphs({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { list: 'bullet', level: 0 },
          content: [
            { type: 'text', text: 'Holz', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' und Leim' },
          ],
        },
      ],
    });
    const box = { width: 200, height: null, align: 'start', attempts: fixedSize(10) } as const;
    const layout = layoutText(paragraphs, box, wideBold, () => []);

    const rects = rangeRects(
      { paragraphs: paragraphs.map(({ text }) => text), layout, boxWidth: 200 },
      { paragraph: 0, start: 2, end: 8 },
      wideBold,
    );

    // The indent of 12.5 and two bold letters, then two more of them and four plain ones.
    expect(rects).toEqual([{ x: 32.5, y: 0, width: 40, height: 13 }]);
  });

  it('SVE-01 AK2: with Arabic text should surround the line, because only the browser knows more', () => {
    expect(rectsOf(['مرحبا بكم'], [0, 6, 9])).toEqual([[55, 0, 45, 13]]);
  });
});

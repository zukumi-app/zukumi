import type { Mark } from '@zukumi/model';
import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import { graphemes } from './characters.ts';
import {
  attemptsUpTo,
  fixedSize,
  layoutText as layoutStyled,
  NOTE_ATTEMPTS,
  onPixelGrid,
  type TextBox,
  type TextLayout,
} from './layout.ts';
import type { TextMeasure } from './measure.ts';
import { plainParagraph, styledParagraphs } from './styled.ts';
import { createWordSplitter, loadHyphenate, type SplitWord } from './word-breaks.ts';

/** Every character is half as wide as it is high, close to the average of the board font. */
function halfAsWideAsHigh(text: string, fontSize: number): number {
  return (graphemes(text).length * fontSize) / 2;
}

const measure: TextMeasure = {
  width: halfAsWideAsHigh,
  advance: halfAsWideAsHigh,
  snap: (distance) => distance,
  baseline: (_fontSize, lineHeight) => lineHeight * 0.75,
  hasWholeBaselines: true,
  fontScale: 1,
};
const wholeWords: SplitWord = () => [];

function layoutText(texts: readonly string[], ...rest: LayoutOptions): TextLayout {
  return layoutStyled(texts.map(plainParagraph), ...rest);
}
type LayoutOptions = [box: TextBox, measure: TextMeasure, splitWord: SplitWord];

const note: TextBox = { width: 168, height: 160, align: 'center', attempts: NOTE_ATTEMPTS };

function box(changes: Partial<TextBox> = {}): TextBox {
  return { width: 100, height: null, align: 'start', attempts: fixedSize(10), ...changes };
}

function linesOf(texts: readonly string[], layout: TextLayout): string[] {
  return layout.lines.map(
    ({ paragraph, start, end, hyphen }) =>
      (texts[paragraph] ?? '').slice(start, end) + (hyphen ? '-' : ''),
  );
}

describe('text layout', () => {
  let german: SplitWord;
  beforeAll(async () => {
    german = createWordSplitter('de', await loadHyphenate('de'));
  });

  it('NOT-04 AK1: with a short text should use the largest size that fits', () => {
    const { fontSize } = layoutText(['Ja'], note, measure, german);

    expect(fontSize).toBe(72);
  });

  it('NOT-04 AK5: with a greatest size should start there, and still shrink what does not fit', () => {
    const limited = { ...note, attempts: attemptsUpTo(18) };

    expect(layoutText(['Ja'], limited, measure, german).fontSize).toBe(18);
    expect(layoutText(['Wort '.repeat(120)], limited, measure, german).fontSize).toBe(12);
  });

  it('NOT-04 AK5: with a greatest size below the smallest one should use it all the same', () => {
    const limited = { ...note, attempts: attemptsUpTo(8.4) };

    expect(layoutText(['Ja'], limited, measure, german).fontSize).toBe(8.4);
  });

  it('NOT-04 AK5: with no greatest size should change nothing', () => {
    expect(attemptsUpTo(null)).toBe(NOTE_ATTEMPTS);
  });

  it('NOT-04 AK1: with more text should shrink it without changing the box', () => {
    const { fontSize, overflows } = layoutText(
      ['Holz sortieren '.repeat(6)],
      note,
      measure,
      german,
    );

    expect({ fontSize, overflows }).toEqual({ fontSize: 20, overflows: false });
  });

  it('NOT-04 AK3: with a long compound should divide it at the joints in at least 14 px', () => {
    const texts = ['Bitte die Haftpflichtversicherungsbescheinigung bis Freitag abgeben'];

    const layout = layoutText(texts, note, measure, german);

    expect(layout.fontSize).toBeGreaterThanOrEqual(14);
    expect(linesOf(texts, layout)).toEqual([
      'Bitte die',
      'Haftpflicht-',
      'versicherungs-',
      'bescheinigung',
      'bis Freitag',
      'abgeben',
    ]);
  });

  it('with a word that fits at 20 px should shrink instead of dividing it', () => {
    const texts = ['Werkzeugverleih'];

    const layout = layoutText(texts, note, measure, german);

    expect({ size: layout.fontSize, lines: linesOf(texts, layout) }).toEqual({
      size: 20,
      lines: ['Werkzeugverleih'],
    });
  });

  it('OBJ-03: with room for a prefix only should divide after it rather than without a hyphen', () => {
    const texts = ['Entscheidung'];

    const layout = layoutText(texts, box({ width: 42 }), measure, german);

    expect(linesOf(texts, layout)).toEqual(['Ent-', 'schei-', 'dung']);
  });

  it('NOT-04 AK6: with more text than the smallest size holds should report it', () => {
    const { fontSize, overflows } = layoutText(['Holz '.repeat(200)], note, measure, german);

    expect({ fontSize, overflows }).toEqual({ fontSize: 12, overflows: true });
  });

  it('SPR-03 AK2: with an existing hyphen should break after it', () => {
    const texts = ['Nordrhein-Westfalen-Treffen'];

    const layout = layoutText(texts, box(), measure, wholeWords);

    expect(linesOf(texts, layout)).toEqual(['Nordrhein-Westfalen-', 'Treffen']);
  });

  it('with a single letter before a hyphen should keep both together', () => {
    const texts = ['Verteiler per E-Mail'];

    const layout = layoutText(texts, box({ width: 80 }), measure, wholeWords);

    expect(linesOf(texts, layout)).toEqual(['Verteiler per', 'E-Mail']);
  });

  it('SPR-03 AK2: with a long word and no patterns should break it anywhere', () => {
    const texts = ['Haftpflichtversicherung'];

    const layout = layoutText(texts, box({ width: 50 }), measure, wholeWords);

    expect(linesOf(texts, layout)).toEqual(['Haftpflich', 'tversicher', 'ung']);
  });

  it('with a web address should never add a hyphen', () => {
    const layout = layoutText(
      ['https://leihwerk.example/werkzeugverleih-lindenau/reservierungen'],
      box(),
      measure,
      german,
    );

    expect(layout.lines.some(({ hyphen }) => hyphen)).toBe(false);
  });

  it('with emoji should give each the same room and keep sequences whole', () => {
    const texts = ['👩‍👩‍👧👍🏽🎉'];

    const layout = layoutText(texts, box({ width: 30 }), measure, wholeWords);

    expect(layout.lines.map(({ width }) => width)).toEqual([25, 12.5]);
    expect(linesOf(texts, layout)).toEqual(['👩‍👩‍👧👍🏽', '🎉']);
  });

  it('with spaces at the end of a line should not count them', () => {
    const [line] = layoutText(['Holz   '], box(), measure, wholeWords).lines;

    expect(line).toMatchObject({ end: 4, next: 7, width: 20 });
  });

  it('with an empty paragraph should keep a line for it', () => {
    const { lines } = layoutText(['Holz', '', 'Leim'], box(), measure, wholeWords);

    expect(lines.map(({ paragraph, width }) => ({ paragraph, width }))).toEqual([
      { paragraph: 0, width: 20 },
      { paragraph: 1, width: 0 },
      { paragraph: 2, width: 20 },
    ]);
  });

  it.each([
    { align: 'start' as const, inset: 0 },
    { align: 'center' as const, inset: 40 },
    { align: 'end' as const, inset: 80 },
  ])('with alignment $align should leave $inset before the line', ({ align, inset }) => {
    const [line] = layoutText(['Holz'], box({ align }), measure, wholeWords).lines;

    expect(line?.inset).toBe(inset);
  });

  it.each([
    { verticalAlign: 'top' as const, offsetTop: 0 },
    { verticalAlign: 'middle' as const, offsetTop: 43 },
    { verticalAlign: 'bottom' as const, offsetTop: 87 },
  ])('OBJ-14 AK6: with $verticalAlign should leave $offsetTop above', (change) => {
    const { verticalAlign, offsetTop } = change;
    const layout = layoutText(['Holz'], box({ height: 100, verticalAlign }), measure, wholeWords);

    expect(layout.offsetTop).toBe(offsetTop);
  });

  it('OBJ-14 AK6: with more text than fits should begin at the top all the same', () => {
    const tall = Array.from({ length: 20 }, () => 'Holz');

    const layout = layoutText(
      tall,
      box({ height: 100, verticalAlign: 'bottom' }),
      measure,
      wholeWords,
    );

    expect(layout.offsetTop).toBe(0);
  });

  it('with Arabic text should read from the right', () => {
    const { lines } = layoutText(['14 مرحبا', 'Holz مرحبا'], box(), measure, wholeWords);

    expect(lines.map(({ direction }) => direction)).toEqual(['rtl', 'ltr']);
  });

  it('with any text should keep every character in exactly one line', () => {
    const characters = fc.constantFrom(
      'a',
      'M',
      'ü',
      'u\u0308',
      ' ',
      '-',
      '👍🏽',
      'م',
      'versicherung',
    );
    const text = fc.array(characters, { maxLength: 60 }).map((parts) => parts.join(''));

    fc.assert(
      fc.property(text, fc.integer({ min: 1, max: 200 }), (content, width) => {
        const { lines } = layoutText([content], box({ width }), measure, german);
        const starts = lines.map(({ start }) => start);
        const previousEnds = [0, ...lines.map(({ next }) => next)];
        expect(starts).toEqual(previousEnds.slice(0, -1));
        expect(previousEnds.at(-1)).toBe(content.length);
      }),
    );
  });

  it('with any text should only exceed the width with a single character', () => {
    const text = fc.string({ unit: 'grapheme', maxLength: 60 });

    fc.assert(
      fc.property(text, fc.integer({ min: 1, max: 200 }), (content, width) => {
        const { lines } = layoutText([content], box({ width }), measure, german);
        const tooWide = lines.filter((line) => line.width > width);
        expect(
          tooWide.filter(({ start, end }) => graphemes(content.slice(start, end)).length > 1),
        ).toEqual([]);
      }),
    );
  });

  it('with a fractional pixel ratio should put every line on whole device pixels', () => {
    const layout = layoutText(['Holz', 'Leim'], box({ height: 43 }), measure, wholeWords);

    const { offsetTop, lineHeight } = onPixelGrid(layout, 1.25);

    expect([offsetTop * 1.25, lineHeight * 1.25]).toEqual([10, 16]);
  });

  it('with thousands of characters without a space should not measure them again for every line', () => {
    const text = 'versicherung'.repeat(800);
    let measured = 0;
    const counting: TextMeasure = {
      ...measure,
      width: (piece, fontSize) => {
        measured += piece.length;
        return (piece.length * fontSize) / 2;
      },
    };

    const { lines } = layoutText([text], note, counting, german);

    expect(lines.at(-1)?.next).toBe(text.length);
    // Reading the text once for each size and way of breaking it, with some room for trying.
    expect(measured).toBeLessThan(text.length * NOTE_ATTEMPTS.length * 40);
  });
});

describe('laying out several looks', () => {
  const wideBold: TextMeasure = {
    ...measure,
    width: (text, fontSize, face) =>
      measure.width(text, fontSize, face) * (face.startsWith('bold') ? 2 : 1),
  };

  it('OBJ-01 AK3: with bold words should break where their width asks for it', () => {
    const paragraphs = styledParagraphs({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Holz ' },
            { type: 'text', text: 'Leim', marks: [{ type: 'bold' }] },
          ],
        },
      ],
    });

    const fits = layoutStyled(paragraphs, box({ width: 65 }), wideBold, wholeWords);
    const breaks = layoutStyled(paragraphs, box({ width: 64 }), wideBold, wholeWords);

    expect([fits.lines.length, breaks.lines.length]).toEqual([1, 2]);
  });

  it('OBJ-01 AK3: with a word in two looks should not break between them', () => {
    const paragraphs = styledParagraphs({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Holz Le' },
            { type: 'text', text: 'im', marks: [{ type: 'italic' }] },
          ],
        },
      ],
    });

    const { lines } = layoutStyled(paragraphs, box({ width: 35 }), measure, wholeWords);

    expect(lines.map(({ start, end }) => [start, end])).toEqual([
      [0, 4],
      [5, 9],
    ]);
    expect(lines[1]?.parts.map(({ start, end, look }) => [start, end, look.face])).toEqual([
      [5, 7, 'regular'],
      [7, 9, 'italic'],
    ]);
  });

  it('OBJ-01 AK3: with any looks should cover every character of a line exactly once', () => {
    const node = fc.record({
      text: fc.constantFrom('Holz', ' ', 'leim ', '👍🏽', 'م', 'ü-'),
      marks: fc.constantFrom<Mark[]>([], [{ type: 'bold' }], [{ type: 'underline' }]),
    });
    const content = fc.array(node, { minLength: 1, maxLength: 20 });
    fc.assert(
      fc.property(content, fc.integer({ min: 10, max: 200 }), (nodes, width) => {
        const paragraphs = styledParagraphs({
          type: 'doc',
          content: [
            { type: 'paragraph', content: nodes.map((part) => ({ type: 'text', ...part })) },
          ],
        });
        const { lines } = layoutStyled(paragraphs, box({ width }), measure, wholeWords);
        for (const { start, next, parts } of lines) {
          const borders = parts.flatMap((part) => [part.start, part.end]);
          expect(borders.filter((_, index) => index % 2 === 0)).toEqual([
            ...(parts.length === 0 ? [] : [start]),
            ...borders.filter((_, index) => index % 2 === 1).slice(0, -1),
          ]);
          expect(borders.at(-1) ?? next).toBe(next);
        }
      }),
    );
  });
});

describe('laying out very long words', () => {
  const LENGTH = 2_900;
  const bold: Mark[] = [{ type: 'bold' }];
  const styledWord = (letter: string, marksOf: (index: number) => Mark[]) =>
    styledParagraphs({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: Array.from({ length: LENGTH }, (_, index) => ({
            type: 'text',
            text: letter,
            marks: marksOf(index),
          })),
        },
      ],
    });

  it('OBJ-01 AK3: with a bold word of thousands of letters should not measure them again for every line', async () => {
    const english = createWordSplitter('en', await loadHyphenate('en'));
    let measured = 0;
    const counting: TextMeasure = {
      ...measure,
      width(text, fontSize, face) {
        measured += text.length;
        return measure.width(text, fontSize, face);
      },
    };
    const word = styledWord('c', () => bold);

    const { lines } = layoutStyled(word, note, counting, english);

    expect(lines.at(-1)?.next).toBe(LENGTH);
    expect(measured).toBeLessThan(LENGTH * NOTE_ATTEMPTS.length * 40);
  });

  // Going through all looks and pictures for every measurement would take minutes.
  it('OBJ-01 AK3: with thousands of emoji in changing looks should finish in time', () => {
    const word = styledWord('👍', (index) => (index % 2 === 0 ? bold : []));

    const { lines } = layoutStyled(word, note, measure, wholeWords);

    expect(lines.at(-1)?.next).toBe(LENGTH * '👍'.length);
    expect(lines[0]?.parts.every(({ isPicture }) => isPicture)).toBe(true);
  });
});

describe('laying out lists', () => {
  const list = (type: 'bullet' | 'number' | 'check', count: number, level = 0) =>
    styledParagraphs({
      type: 'doc',
      content: Array.from({ length: count }, () => ({
        type: 'paragraph',
        attrs: { list: type, level, ...(type === 'check' && { checked: true }) },
        content: [{ type: 'text', text: 'Holz' }],
      })),
    });
  const wide = box({ width: 400, align: 'center' });

  it('OBJ-01 AK3: with deeper levels should move the text by the same step for each', () => {
    const insets = [0, 1, 2].map(
      (level) => layoutStyled(list('bullet', 1, level), wide, measure, wholeWords).lines[0]?.inset,
    );

    expect(insets).toEqual([12.5, 25, 37.5]);
  });

  it('OBJ-04 AK21: with a list on a line should keep it in the middle as a whole', () => {
    const box = { ...wide, centersLists: true };

    const { lines, width } = layoutStyled(
      [...list('bullet', 1), plainParagraph('Einkaufszettel')],
      box,
      measure,
      wholeWords,
    );

    const [item, other] = lines;
    const aside = (wide.width - width) / 2;
    expect(other).toMatchObject({ inset: aside, width });
    expect(item?.inset).toBeGreaterThan(aside);
    expect(item?.marker?.x).toBeGreaterThan(aside);
  });

  it('OBJ-01 AK3: with a list should align the whole text at the start', () => {
    const paragraphs = [plainParagraph('Einkauf'), ...list('bullet', 1)];

    const { lines } = layoutStyled(paragraphs, wide, measure, wholeWords);

    expect(lines.map(({ inset }) => inset)).toEqual([0, 12.5]);
  });

  it('OBJ-01 AK3: with long numbers should give every item room for them', () => {
    const { lines } = layoutStyled(list('number', 100), wide, measure, wholeWords);

    const markers = lines.map(({ marker }) => marker);
    expect(markers[99]).toMatchObject({ text: '100.', x: 0, width: 20 });
    // Numbers end at the same place, and the text begins a little further.
    expect(new Set(markers.map((marker) => (marker?.x ?? 0) + (marker?.width ?? 0)))).toEqual(
      new Set([20]),
    );
    expect(new Set(lines.map(({ inset }) => inset))).toEqual(new Set([23.5]));
  });

  it('OBJ-01 AK3: with an item of two lines should have one marker and one edge', () => {
    const paragraphs = styledParagraphs({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { list: 'check', level: 0, checked: true },
          content: [{ type: 'text', text: 'Holz Leim' }],
        },
      ],
    });

    const { lines, width } = layoutStyled(paragraphs, box({ width: 40 }), measure, wholeWords);

    expect(lines.map(({ inset }) => inset)).toEqual([12.5, 12.5]);
    expect(lines.map(({ marker }) => marker?.checked ?? null)).toEqual([true, null]);
    expect(width).toBe(32.5);
  });
});

import * as fc from 'fast-check';
import { beforeAll, expect, it } from 'vitest';
import { graphemes } from './characters.ts';
import {
  attemptsUpTo,
  layoutText as layoutStyled,
  NOTE_ATTEMPTS,
  onPixelGrid,
  sizeForCharacters,
} from './layout.ts';
import type { TextMeasure } from './measure.ts';
import { styledParagraphs } from './styled.ts';
import { createWordSplitter, loadHyphenate, type SplitWord } from './word-breaks.ts';
import { measure, wholeWords, layoutText, note, box, linesOf } from './test-support/layout.ts';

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
  const { fontSize, overflows } = layoutText(['Holz sortieren '.repeat(6)], note, measure, german);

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

it.each([
  ['wide enough for each character', 20, 40, ['H', 'o', 'l', 'z']],
  ['narrower than a character', 10, 20, ['H', 'o', 'l', 'z']],
  ['too narrow for the smallest size', 2, 12, ['H', 'o', 'l', 'z']],
])(
  'OBJ-08: with a box %s should keep the size as large as possible',
  (_case, width, size, lines) => {
    const layout = layoutText(
      ['Holz'],
      box({ width, attempts: sizeForCharacters(40) }),
      measure,
      wholeWords,
    );

    expect(layout.fontSize).toBe(size);
    expect(linesOf(['Holz'], layout)).toEqual(lines);
  },
);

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

it.each(['ltr', 'rtl'] as const)('with %s chosen should not ask the first letter', (direction) => {
  const content = ['مرحبا Holz', 'Holz مرحبا', '14'].map((text) => ({
    type: 'paragraph' as const,
    direction,
    content: [{ type: 'text' as const, text }],
  }));

  const { lines } = layoutStyled(
    styledParagraphs({ type: 'doc', content }),
    box(),
    measure,
    wholeWords,
  );

  expect(lines.map((line) => line.direction)).toEqual([direction, direction, direction]);
});

it('with Arabic text should read from the right', () => {
  const { lines } = layoutText(['14 مرحبا', 'Holz مرحبا'], box(), measure, wholeWords);

  expect(lines.map(({ direction }) => direction)).toEqual(['rtl', 'ltr']);
});

it('with any text should keep every character in exactly one line', async () => {
  const characters = fc.constantFrom('a', 'M', 'ü', 'u\u0308', ' ', '-', '👍🏽', 'م', 'versicherung');
  const text = fc.array(characters, { maxLength: 60 }).map((parts) => parts.join(''));

  await fc.assert(
    fc.property(text, fc.integer({ min: 1, max: 200 }), (content, width) => {
      const { lines } = layoutText([content], box({ width }), measure, german);
      const starts = lines.map(({ start }) => start);
      const previousEnds = [0, ...lines.map(({ next }) => next)];
      expect(starts).toEqual(previousEnds.slice(0, -1));
      expect(previousEnds.at(-1)).toBe(content.length);
    }),
  );
});

it('with any text should only exceed the width with a single character', async () => {
  const text = fc.string({ unit: 'grapheme', maxLength: 60 });

  await fc.assert(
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

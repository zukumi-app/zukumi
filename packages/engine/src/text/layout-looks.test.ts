import type { Mark } from '@zukumi/model';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { layoutText as layoutStyled, NOTE_ATTEMPTS, type TextLayout } from './layout.ts';
import type { TextMeasure } from './measure.ts';
import { plainParagraph, styledParagraphs } from './styled.ts';
import { createWordSplitter, loadHyphenate, type SplitWord } from './word-breaks.ts';
import {
  measure,
  wholeWords,
  note,
  box,
  wideBold,
  LENGTH,
  bold,
  styledWord,
  list,
  wide,
} from './test-support/layout.ts';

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

it('with a program should give all letters the same width and never divide words into syllables', () => {
  const paragraphs = styledParagraphs({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'let ' },
          { type: 'text', text: 'workbench', marks: [{ type: 'bold' }] },
        ],
      },
    ],
  });
  const inTheMiddle: SplitWord = () => [{ offset: 4, joint: true, poor: false }];

  const [words, program] = [false, true].map((isCode) =>
    layoutStyled(paragraphs, box({ width: 25, isCode }), measure, inTheMiddle),
  );

  const looksOf = (layout: TextLayout | undefined) => ({
    faces: [...new Set(layout?.lines.flatMap(({ parts }) => parts.map(({ look }) => look.face)))],
    isDivided: layout?.lines.some(({ hyphen }) => hyphen),
    leading: layout?.face,
  });
  expect([looksOf(words), looksOf(program)]).toEqual([
    { faces: ['regular', 'bold'], isDivided: true, leading: undefined },
    { faces: ['mono'], isDivided: false, leading: 'mono' },
  ]);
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

it('OBJ-01 AK3: with any looks should cover every character of a line exactly once', async () => {
  const node = fc.record({
    text: fc.constantFrom('Holz', ' ', 'leim ', '👍🏽', 'م', 'ü-'),
    marks: fc.constantFrom<Mark[]>([], [{ type: 'bold' }], [{ type: 'underline' }]),
  });
  const content = fc.array(node, { minLength: 1, maxLength: 20 });
  await fc.assert(
    fc.property(content, fc.integer({ min: 10, max: 200 }), (nodes, width) => {
      const paragraphs = styledParagraphs({
        type: 'doc',
        content: [{ type: 'paragraph', content: nodes.map((part) => ({ type: 'text', ...part })) }],
      });
      const { lines } = layoutStyled(paragraphs, box({ width }), measure, wholeWords);
      for (const { start, next, parts } of lines) {
        const borders = parts.flatMap((part) => [part.start, part.end]);
        expect(borders.filter((...[, index]) => index % 2 === 0)).toEqual([
          ...(parts.length === 0 ? [] : [start]),
          ...borders.filter((...[, index]) => index % 2 === 1).slice(0, -1),
        ]);
        expect(borders.at(-1) ?? next).toBe(next);
      }
    }),
  );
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

it('OBJ-01 AK3: with deeper levels should move the text by the same step for each', () => {
  const insets = [0, 1, 2].map(
    (level) => layoutStyled(list('bullet', 1, level), wide, measure, wholeWords).lines[0]?.inset,
  );

  expect(insets).toEqual([12.5, 25, 37.5]);
});

it('OBJ-04 AK21: with a list on a line should keep it in the middle as a whole', () => {
  const centered = { ...wide, centersLists: true };

  const { lines, width } = layoutStyled(
    [...list('bullet', 1), plainParagraph('Einkaufszettel')],
    centered,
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

it('with a line that goes on with an item should set it below its words, without a marker', () => {
  const [item = plainParagraph('')] = list('check', 1, 1);

  const { lines } = layoutStyled([item, { ...item, goesOn: true }], wide, measure, wholeWords);

  expect(lines.map(({ inset, marker }) => [inset, marker?.type])).toEqual([
    [25, 'check'],
    [25, undefined],
  ]);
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

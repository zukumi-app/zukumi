import type { TextLine } from '@zukumi/engine';
import type { Decoration } from 'prosemirror-view';
import { expect, it } from 'vitest';
import { docFrom, plainContent } from './editor-schema';
import { lineDecorations, signDecorations } from './line-decorations';
import { attributesOf } from './test-support/decorations';

type Part = TextLine['parts'][number];

const part = (start: number, end: number, change: Partial<Part> = {}): Part => ({
  start,
  end,
  look: { start, end, face: 'regular', color: null, underline: false, strike: false, href: null },
  isPicture: false,
  inset: 0,
  width: 0,
  ...change,
});

const line = (start: number, next: number, change: Partial<TextLine> = {}): TextLine => ({
  paragraph: 0,
  start,
  end: next,
  next,
  hyphen: false,
  direction: 'ltr',
  inset: 0,
  width: 0,
  pictures: [],
  ...{ top: 0, height: 26, fontSize: 20 },
  parts: start === next ? [] : [part(start, next)],
  marker: null,
  ...change,
});

/** Between two runs of letters a tiny distance keeps the browser from kerning them. */
const distances = (before: number, after = 0, apart = 0): string =>
  `margin-inline:${String(before)}px ${String(after - apart)}px;padding-inline-end:${String(apart)}px`;

/** Place, kind and distances of every decoration, as the page will get them. */
function shown(text: string, ...lines: TextLine[]): unknown[] {
  const doc = docFrom(plainContent(text));
  return lineDecorations(doc, lines, 20)
    .find()
    .map((decoration: Decoration) => {
      const attrs = attributesOf(decoration);
      return [decoration.from, decoration.to, attrs['class'] ?? attrs['dir'], attrs['style']];
    });
}

it('OBJ-01 AK1: with a broken line should end it exactly where the canvas does', () => {
  const lines = [line(0, 4, { inset: 3 }), line(4, 7, { inset: 5 })];

  expect(shown('one two', ...lines)).toEqual([
    [0, 9, 'ltr', ''],
    [1, 5, 'line-end', distances(3)],
    [5, 8, 'run', distances(5)],
  ]);
});

it('OBJ-01 AK1: with a hyphenated word should show the hyphen without adding it to the text', () => {
  const lines = [line(0, 3, { hyphen: true }), line(3, 6)];

  expect(shown('Zeilen', ...lines)).toContainEqual([1, 4, 'line-end hyphen', distances(0)]);
});

it('OBJ-01 AK1: with an emoji should give it its own width inside the line', () => {
  const parts = [part(0, 1), part(1, 3, { isPicture: true, inset: 2 }), part(3, 4)];
  const lines = [line(0, 4, { parts, inset: 6 })];

  expect(shown('a🎉b', ...lines).slice(1)).toEqual(
    [
      [2, 4, 'run picture', distances(2, 2)],
      [1, 2, 'run', distances(6)],
      [4, 5, 'run', distances(0)],
    ].toSorted((a, b) => Number(a[0]) - Number(b[0])),
  );
});

it('OBJ-01 AK5: with an empty paragraph and one from right to left should carry both', () => {
  const lines = [line(0, 0, { inset: 40 }), line(0, 5, { paragraph: 1, direction: 'rtl' })];

  expect(shown('\nمرحبا', ...lines)).toEqual([
    [0, 2, 'ltr', 'padding-inline-start:40px'],
    [2, 9, 'rtl', ''],
    [3, 8, 'run', distances(0)],
  ]);
});

it('with lines of a longer text should leave out what no longer exists', () => {
  expect(shown('one', line(0, 9), line(0, 2, { paragraph: 4 }))).toEqual([]);
});

it('OBJ-01 AK3: with several looks in a line should begin and end the line only once', () => {
  const lines = [
    line(0, 3, { inset: 25, parts: [part(0, 1), part(1, 3)] }),
    line(3, 4, { inset: 25 }),
  ];

  expect(shown('ab c', ...lines).slice(1)).toEqual([
    [1, 2, 'run', distances(25, 0, 0.02)],
    [2, 4, 'line-end', distances(0)],
    [4, 5, 'run', distances(25)],
  ]);
});

it('with characters of an own size should let only the largest give the line its height', () => {
  const sized = (start: number, end: number, share: number): Part => {
    const plain = part(start, end);
    return { ...plain, look: { ...plain.look, share } };
  };
  const parts = [part(0, 1), sized(1, 2, 2), sized(2, 3, 0.5)];

  expect(
    shown('abc', line(0, 3, { parts, fontSize: 40, height: 52 }))
      .slice(1)
      .map((each) => (Array.isArray(each) ? String(each[3]).split(';').slice(2) : each)),
  ).toEqual([[], ['font-size:40px', 'line-height:52px'], ['font-size:10px', 'line-height:0px']]);
});

it('OBJ-01 AK3: with a list in a field no canvas draws around should show its signs there', () => {
  const marker = (type: 'number' | 'check', text: string, checked = false) => ({
    type,
    text,
    x: 0,
    width: 0,
    checked,
  });
  const doc = docFrom({
    type: 'doc',
    content: [
      { type: 'paragraph', attrs: { list: 'number', level: 1 } },
      { type: 'paragraph', attrs: { list: 'check', level: 0, checked: true } },
      { type: 'paragraph' },
    ],
  });

  const shownSigns = signDecorations(doc, [
    line(0, 0, { marker: marker('number', '3.') }),
    line(0, 0, { paragraph: 1, marker: marker('check', '', true) }),
    line(0, 0, { paragraph: 2 }),
  ])
    .find()
    .map((decoration) => {
      const attrs = attributesOf(decoration);
      return [decoration.from, attrs['data-sign'], attrs['style']];
    });

  expect(shownSigns).toEqual([
    [0, '3.', '--level:1'],
    [2, '☑', '--level:0'],
  ]);
});

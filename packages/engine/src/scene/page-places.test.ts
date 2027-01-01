import { givenText, type Point } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { TextPart } from '../kinds/kind-view.ts';
import type { StyledParagraph, StyledRun } from '../text/index.ts';
import { richText, testMeasure, testObject } from '../test-support.ts';
import { placesOnPage, writtenAt } from './page-places.ts';
import { pageOf } from './text-page.ts';

const EM = 20;
const LETTER = EM / 2;
const LINES = [
  'Meet **on time**, please',
  '',
  '| What | Who |',
  '| --- | --- |',
  '| Cake |  |',
  '| Lamps | Kim |',
];
const WRITTEN = LINES.join('\n');

/** These characters in one look, each piece of them where it stands in the text. */
function shown(...pieces: string[]): StyledParagraph {
  const runs: StyledRun[] = [];
  let text = '';
  for (const piece of pieces) {
    const start = text.length;
    text += piece;
    runs.push({
      ...{ start, end: text.length, written: WRITTEN.indexOf(piece) },
      ...{ face: 'regular', color: null, underline: false, strike: false, href: null },
    });
  }
  return { text, runs, list: null, direction: null, number: null };
}

const PARTS: readonly TextPart[] = [
  { type: 'words', level: 0, paragraphs: [shown('Meet ', 'on time', ', please')] },
  {
    type: 'table',
    rows: [
      [shown('What'), shown('Who')],
      [shown('Cake'), shown()],
      [shown('Lamps'), shown('Kim')],
    ],
    sides: [],
  },
];

const text = testObject(
  'a',
  'text',
  { readAs: 'markdown', sizing: 'fixed', width: 440, fontSize: EM },
  WRITTEN,
);
const { items } = pageOf(text, PARTS, 'ltr', { measure: testMeasure, splitWord: () => [] });

function itemWith(words: string) {
  const found = items.find((item) => item.type === 'text' && item.text.paragraphs[0] === words);
  if (found?.type !== 'text') throw new Error('Nobody sees these words.');
  return found;
}

/** Within the first line of some words, that many letters from their beginning. */
function pointIn(words: string, letters: number): Point {
  const { x, y } = itemWith(words);
  return { x: x + letters * LETTER, y: y + EM / 2 };
}

const page = { items, foundIn: WRITTEN };
const givenIn = (lines: readonly string[]) => givenText(richText(lines.join('\n')));

/** The line as people have written it, with the caret in it. */
function caretAt(point: Point, lines = LINES): string {
  const { paragraph, at } = writtenAt(page, givenIn(lines), point, testMeasure);
  const line = lines[paragraph] ?? '';
  return `${line.slice(0, at)}^${line.slice(at)}`;
}

describe('a point on a page', () => {
  it.each([
    ['in the middle of a word', pointIn('Kim', 1.1), '| Lamps | K^im |'],
    ['closer to the next letter', pointIn('Kim', 1.9), '| Lamps | Ki^m |'],
    ['behind all words of a line', pointIn('Kim', 9), '| Lamps | Kim^ |'],
    ['ahead of a line', pointIn('Lamps', -5), '| ^Lamps | Kim |'],
    ['within bold words', pointIn('Meet on time, please', 8.1), 'Meet **on ^time**, please'],
    ['behind bold words', pointIn('Meet on time, please', 13.1), 'Meet **on time**,^ please'],
    ['far below everything', { x: 0, y: 5_000 }, '| ^Lamps | Kim |'],
  ])('%s should mean the characters next to it', (_, point, expected) => {
    expect(caretAt(point)).toBe(expected);
  });

  it('in an empty cell should mean the end of the words before it', () => {
    const { x } = itemWith('Kim');
    const { y } = itemWith('Cake');

    expect(caretAt({ x: x + LETTER, y: y + EM / 2 })).toBe('| Cake^ |  |');
  });

  it('with no words ahead of it should mean the beginning', () => {
    const { x, y } = itemWith('Meet on time, please');
    const head: TextPart = { type: 'table', rows: [[shown(), shown('Who')]], sides: [] };
    const [first] = pageOf(text, [head], 'ltr', {
      measure: testMeasure,
      splitWord: () => [],
    }).items;

    const place = writtenAt(
      { ...page, items: first === undefined ? [] : [first] },
      givenIn(LINES),
      { x, y },
      testMeasure,
    );

    expect(place).toEqual({ paragraph: 0, at: 0 });
  });

  it.each([
    ['a line written ahead of it', ['Hello', ...LINES], '| Lamps | K^im |'],
    ['a line written behind it', [...LINES, 'Hello'], '| Lamps | K^im |'],
    ['the lines ahead of it gone', LINES.slice(2), '| Lamps | K^im |'],
    ['its own line written anew', [...LINES.slice(0, -1), 'Hello'], 'Hello^'],
  ])('with %s since should mean the same words where they are now', (_, lines, expected) => {
    expect(caretAt(pointIn('Kim', 1.1), lines)).toBe(expected);
  });
});

it('with the sign of a list pointed at should mean the beginning of its item', () => {
  const list = givenText({
    type: 'doc',
    content: [
      ...richText('Plan').content,
      { ...richText('Lamps').content[0], type: 'paragraph', attrs: { list: 'check', level: 0 } },
    ],
  });
  const paragraph = shown('Lamps');
  const runs = paragraph.runs.map((run) => ({ ...run, written: 'Plan\n- '.length }));
  const part: TextPart = { type: 'words', level: 0, paragraphs: [{ ...paragraph, runs }] };
  const tools = { measure: testMeasure, splitWord: () => [] };
  const own = { items: pageOf(text, [part], 'ltr', tools).items, foundIn: list.text };

  const place = writtenAt(own, list, { x: 0, y: 0 }, testMeasure);

  expect(place).toEqual({ paragraph: 1, at: 0 });
});

describe('written characters on a page', () => {
  const placesOf = (words: string, lines = LINES): number[][] => {
    const paragraph = lines.findIndex((line) => line.includes(words));
    const start = lines[paragraph]?.indexOf(words) ?? 0;
    const range = { paragraph, start, end: start + words.length };
    const places = placesOnPage(page, givenIn(lines), range, testMeasure);
    return places.map(({ x, width }) => [x, width]);
  };

  it('with a word in a table should stand in its cell', () => {
    const { x } = itemWith('Kim');

    expect(placesOf('Kim')).toEqual([[x, 3 * LETTER]]);
  });

  it('with signs between them should stand next to each other', () => {
    const { x } = itemWith('Meet on time, please');

    expect(placesOf('Meet **on')).toEqual([[x, 7 * LETTER]]);
  });

  it('with nothing but signs should stand nowhere', () => {
    expect(placesOf('| --- |')).toEqual([]);
  });

  it.each([
    ['ahead of', ['Hello', ...LINES]],
    ['behind', [...LINES, 'Hello']],
  ])('with others written %s them since should stand where people still see them', (_, lines) => {
    const { x } = itemWith('Kim');

    expect(placesOf('Kim', lines)).toEqual([[x, 3 * LETTER]]);
  });

  it.each([
    ['written since', 'Hello', ['Hello', ...LINES]],
    ['written since in place of others', 'Hello', [...LINES.slice(0, -1), '| Lamps | Hello |']],
    ['between others written since', 'Lamps', ['Hello', ...LINES, 'Hello']],
  ])('%s should stand nowhere yet', (_, words, lines) => {
    expect(placesOf(words, lines)).toEqual([]);
  });
});

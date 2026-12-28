import type { Mark, ParagraphAttrs } from '@zukumi/model';
import { describe, expect, it, vi } from 'vitest';
import { graphemes } from './characters.ts';
import { drawText } from './draw.ts';
import { fixedSize, layoutText } from './layout.ts';
import type { TextMeasure } from './measure.ts';
import { plainParagraph, type StyledParagraph, styledParagraphs } from './styled.ts';
import type { SplitWord } from './word-breaks.ts';
import { quietPencil } from '../test-support.ts';

function halfAsWideAsHigh(text: string, fontSize: number): number {
  return (graphemes(text).length * fontSize) / 2;
}

const measure: TextMeasure = {
  width: halfAsWideAsHigh,
  advance: halfAsWideAsHigh,
  snap: (distance) => distance,
  baseline: () => 10.3,
  hasWholeBaselines: true,
  fontScale: 1,
};

/** Remembers what it was made of. */
class OutlinedPath {
  readonly outline: string;

  constructor(outline: string) {
    this.outline = outline;
  }
}

interface Drawn {
  text: string;
  x: number;
  y: number;
}

interface Recorded {
  readonly runs: (Drawn & { ink: unknown; font: string })[];
  readonly lines: { x: number; y: number; width: number; height: number; ink: unknown }[];
  readonly paths: string[];
}

function drawnRuns(
  text: string,
  width: number,
  splitWord: SplitWord = () => [],
  textMeasure: TextMeasure = measure,
): Drawn[] {
  const { runs } = record([plainParagraph(text)], width, { splitWord, textMeasure });
  return runs.map(({ text: run, x, y }) => ({ text: run, x, y }));
}

/** Records what would be drawn. */
function record(
  paragraphs: readonly StyledParagraph[],
  width: number,
  {
    splitWord = () => [],
    textMeasure = measure,
    hasLetters = true,
  }: {
    readonly splitWord?: SplitWord;
    readonly textMeasure?: TextMeasure;
    readonly hasLetters?: boolean;
  } = {},
): Recorded {
  const recorded: Recorded = { runs: [], lines: [], paths: [] };
  vi.stubGlobal('Path2D', OutlinedPath);
  const context = {
    ...quietPencil,
    fillStyle: 'ink',
    font: '',
    stroke: (path?: Path2D) => {
      if (path instanceof OutlinedPath) recorded.paths.push(path.outline);
    },
    fillRect(x: number, y: number, lineWidth: number, height: number) {
      recorded.lines.push({ x, y, width: lineWidth, height, ink: this.fillStyle });
    },
    fillText(run: string, x: number, y: number) {
      if (run === '') return;
      recorded.runs.push({ text: run, x, y, ink: this.fillStyle, font: this.font });
    },
  };
  const box = { width, height: null, align: 'start' as const, attempts: fixedSize(10) };
  drawText(
    context,
    paragraphs.map(({ text }) => text),
    layoutText(paragraphs, box, textMeasure, splitWord),
    { boxWidth: width, pixelRatio: 2, measure: textMeasure, inkOf: String, hasLetters },
  );
  vi.unstubAllGlobals();
  return recorded;
}

describe('drawing text', () => {
  it('with two lines should draw each as one run on whole device pixels', () => {
    const runs = drawnRuns('Holz sortieren', 60);

    expect(runs).toEqual([
      { text: 'Holz', x: 0, y: 10.5 },
      { text: 'sortieren', x: 0, y: 23.5 },
    ]);
  });

  it('OBJ-01 AK1: with a browser that rounds only where text appears should keep the exact baseline', () => {
    const runs = drawnRuns('Holz', 60, () => [], { ...measure, hasWholeBaselines: false });

    expect(runs).toEqual([{ text: 'Holz', x: 0, y: 10.3 }]);
  });

  it('with a divided word should draw the hyphen', () => {
    const runs = drawnRuns('Holzleim', 30, () => [{ offset: 4, joint: true, poor: false }]);

    expect(runs.map(({ text }) => text)).toEqual(['Holz-', 'leim']);
  });

  it('with an emoji should draw it in the middle of its room', () => {
    const runs = drawnRuns('ab🎉cd', 100);

    expect(runs.map(({ text, x }) => ({ text, x }))).toEqual([
      { text: 'ab', x: 0 },
      { text: '🎉', x: 13.75 },
      { text: 'cd', x: 22.5 },
    ]);
  });

  it('with Arabic text should draw the whole line from the right', () => {
    const runs = drawnRuns('مرحبا 🎉', 100);

    expect(runs).toEqual([{ text: 'مرحبا 🎉', x: 100, y: 10.5 }]);
  });
});

function styled(parts: readonly [string, ...Mark[]][], attrs?: ParagraphAttrs): StyledParagraph[] {
  const content = parts.map(([text, ...marks]) => ({ type: 'text' as const, text, marks }));
  return styledParagraphs({
    type: 'doc',
    content: [{ type: 'paragraph', content, ...(attrs !== undefined && { attrs }) }],
  });
}

describe('drawing looks', () => {
  it('OBJ-01 AK3: with bold and coloured words should draw each in its look, side by side', () => {
    const { runs } = record(
      styled([
        ['Holz ', { type: 'bold' }],
        ['Leim', { type: 'color', attrs: { color: 'brick' } }],
        [' da', { type: 'bold' }, { type: 'italic' }],
      ]),
      200,
    );

    expect(runs.map(({ text, x, ink }) => [text, x, ink])).toEqual([
      ['Holz ', 0, 'ink'],
      ['Leim', 25, 'brick'],
      [' da', 45, 'ink'],
    ]);
    expect(runs.map(({ font }) => font.replace(/ 10px.*/, ''))).toEqual([
      '700',
      '450',
      'italic 700',
    ]);
  });

  it('OBJ-01 AK3: with a link should underline it in the colour of the text', () => {
    const { runs, lines } = record(
      styled([['Siehe '], ['hier', { type: 'link', attrs: { href: 'https://example.org/' } }]]),
      200,
    );

    expect(runs[1]).toMatchObject({ text: 'hier', x: 30, ink: 'ink' });
    expect(lines).toEqual([{ x: 30, y: 11.75, width: 20, height: 0.625, ink: 'ink' }]);
  });

  it('OBJ-01 AK3: with text underlined and struck through should draw both lines', () => {
    const { lines } = record(styled([['Holz', { type: 'underline' }, { type: 'strike' }]]), 200);

    expect(lines).toHaveLength(2);
    expect(lines.map(({ x, width }) => [x, width])).toEqual([
      [0, 20],
      [0, 20],
    ]);
  });

  it('OBJ-01 AK3: with several looks in Arabic text should place them from the right', () => {
    const { runs } = record(
      styled([['مرحبا '], ['Holz', { type: 'bold' }], [' Leim'], [' مرحبا', { type: 'bold' }]]),
      200,
    );

    // Latin words within keep their own order, so the first of them stands further left.
    expect(runs.map(({ text, x }) => [text, x])).toEqual([
      ['مرحبا ', 200],
      [' Leim', 170],
      ['Holz', 145],
      [' مرحبا', 125],
    ]);
  });
});

describe('drawing beneath a writing field', () => {
  it('OBJ-01 AK3: with letters shown elsewhere should still draw lines and markers in place', () => {
    const paragraphs = styled([['Holz '], ['Leim', { type: 'strike' }]], {
      list: 'bullet',
      level: 0,
    });

    const all = record(paragraphs, 200);
    const beneath = record(paragraphs, 200, { hasLetters: false });

    expect(beneath.lines).toEqual(all.lines);
    expect(beneath.lines).toHaveLength(1);
    expect(beneath.runs.map(({ text }) => text)).toEqual(['•']);
  });

  it('OBJ-01 AK3: with an emoji in bold text should draw it as the document does', () => {
    const { runs } = record(styled([['Säge 👍', { type: 'bold' }]]), 200);

    expect(runs.map(({ text, font }) => [text, font.slice(0, 3)])).toEqual([
      ['Säge ', '700'],
      ['👍', '450'],
    ]);
  });
});

describe('drawing lists', () => {
  it('OBJ-01 AK3: with a bullet should draw it before the text', () => {
    const { runs } = record(styled([['Holz']], { list: 'bullet', level: 0 }), 200);

    expect(runs.map(({ text, x }) => [text, x])).toEqual([
      ['•', 4],
      ['Holz', 12.5],
    ]);
  });

  it.each([
    { checked: false, paths: 1 },
    { checked: true, paths: 2 },
  ])('OBJ-01 AK3: with a box ticked $checked should draw $paths outlines', ({ checked, paths }) => {
    const recorded = record(styled([['Holz']], { list: 'check', level: 0, checked }), 200);

    expect(recorded.paths).toHaveLength(paths);
  });
});

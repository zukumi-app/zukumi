import type { RichText } from '@zukumi/model';
import { expect, it } from 'vitest';
import { testMeasure } from '../test-support.ts';
import { fixedSize, layoutText, styledParagraphs } from '../text/index.ts';
import type { LaidOutText } from './draw-item.ts';
import { firstLines, oneLine } from './one-line.ts';

/** Two items of a list in bold, five units per letter. */
const content: RichText = {
  type: 'doc',
  content: ['Holz', 'Leim'].map((text) => ({
    type: 'paragraph',
    attrs: { list: 'bullet', level: 0 },
    content: [{ type: 'text', text, marks: [{ type: 'bold' }, { type: 'underline' }] }],
  })),
};

function laidOut(): LaidOutText {
  const paragraphs = styledParagraphs(content);
  const box = { width: 100, height: null, align: 'start', attempts: fixedSize(10) } as const;
  return {
    paragraphs: paragraphs.map(({ text }) => text),
    layout: layoutText(paragraphs, box, testMeasure, () => []),
    boxWidth: 100,
  };
}

it('ZFL-03 AK2: with more text than shown should add only the dots, in the plain look', () => {
  const [, dots] = firstLines(laidOut(), 1, 10);

  const [line] = dots?.text.layout.lines ?? [];
  expect(dots?.text.paragraphs).toEqual(['…']);
  expect(line?.marker).toBeNull();
  expect(line?.parts).toMatchObject([
    { start: 0, end: 1, look: { face: 'regular', underline: false }, width: 10 },
  ]);
});

it('with a list shortened to one line should show its text without the marker', () => {
  const { parts } = oneLine(laidOut(), 10);

  const [line] = parts[0]?.text.layout.lines ?? [];
  expect(line).toMatchObject({ marker: null, inset: 0 });
  expect(line?.parts).toMatchObject([{ start: 0, end: 4, look: { face: 'bold' } }]);
});

import { expect, it } from 'vitest';
import { createMeasure, type TextLayout } from '../text/index.ts';
import { quietPencil } from '../test-support.ts';
import { contextOf } from './canvas-painter.ts';
import type { Drawing } from './drawing.ts';
import { measureWith, textFactsOf } from './text-facts.ts';

type Item = Drawing['groups'][number]['items'][number];

const habits = {
  fontScale: 2,
  letterScale: 1,
  roundsUp: true,
  hasSixtieths: false,
  language: 'ja',
};
const baseline = (fontSize: number, lineHeight: number, face = 'regular'): number =>
  (fontSize + lineHeight + face.length) / 3;
const pencil = {
  ...quietPencil,
  measureText: (text: string) => ({ ...quietPencil.measureText(text), width: text.length * 7.3 }),
};
const document = { createElement: () => ({ width: 0, height: 0, getContext: () => pencil }) };

function words(fontSize: number, lineHeight: number, look: Pick<TextLayout, 'face'> = {}): Item {
  const size = { fontSize, lineHeight, offsetTop: 0, width: 30 };
  const layout = { ...size, ...look, lines: [], overflows: false };
  return {
    ...{ type: 'text', color: 'ink', x: 0, y: 0, scale: 1 },
    text: { paragraphs: ['Saw'], layout, boxWidth: 100 },
  };
}

const facts = textFactsOf({ habits, baseline }, [
  {
    groups: [
      {
        ...{ object: 'a', matrix: [1, 0, 0, 1, 0, 0], opacity: 1 },
        bounds: { x: 0, y: 0, width: 1, height: 1 },
        items: [words(20, 26), words(20, 26, { face: 'mono' }), words(12, 16)],
      },
    ],
  },
]);

it('with the facts of a page should measure the same without it', () => {
  const there = measureWith(document, structuredClone(facts));

  const here = createMeasure(contextOf(document.createElement()), habits, baseline);
  const answers = [here, there].map((measure) => [
    ...[measure.baseline(20, 26), measure.baseline(12, 16), measure.snap(1.23)],
    measure.baseline(20, 26, 'mono'),
    ...[measure.width('Saw', 20, 'bold'), measure.advance('Saw', 12, 'italic')],
    ...[measure.fontScale, measure.letterScale, measure.hasWholeBaselines, measure.language],
  ]);
  expect(answers[1]).toEqual(answers[0]);
});

it('with a size that no drawing has should fail instead of guessing', () => {
  expect(() => measureWith(document, facts).baseline(13, 17)).toThrow('Nobody has measured');
});

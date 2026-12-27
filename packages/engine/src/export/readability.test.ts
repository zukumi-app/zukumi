import { expect, it } from 'vitest';
import type { DrawItem } from '../kinds/draw-item.ts';
import { testMeasure } from '../test-support.ts';
import { fixedSize, layoutText, plainParagraph } from '../text/index.ts';
import type { Drawing } from './drawing.ts';
import { isHardToRead, smallestTextInPoints } from './readability.ts';

function text(size: number, scale = 1): DrawItem {
  const box = { width: 400, height: null, align: 'start', attempts: fixedSize(size) } as const;
  const layout = layoutText([plainParagraph('Holz')], box, testMeasure, () => []);
  const laidOut = { paragraphs: ['Holz'], layout, boxWidth: 400 };
  return { type: 'text', text: laidOut, color: 'ink', x: 0, y: 0, scale };
}

function drawing(width: number, height: number, ...items: DrawItem[]): Drawing {
  const view = { x: 0, y: 0, width, height };
  const matrix = [1, 0, 0, 1, 0, 0] as const;
  const groups = [{ object: 'a', matrix, bounds: view, opacity: 1, items }];
  return { title: null, view, groups, reading: [], order: [] };
}

it('SVE-05 AK2: with a small drawing should keep the text at its own size', () => {
  expect(smallestTextInPoints(drawing(400, 300, text(16), text(24)))).toBe(12);
});

it('SVE-05 AK2: with a board wider than a page should shrink the text with it', () => {
  expect(smallestTextInPoints(drawing(8420, 1000, text(16)))).toBeCloseTo(1.6);
});

it('SVE-05 AK2: with a high board should turn the page', () => {
  expect(smallestTextInPoints(drawing(1000, 8420, text(16)))).toBeCloseTo(1.6);
});

it('SVE-05 AK2: with a note made smaller should count the size people see', () => {
  expect(smallestTextInPoints(drawing(400, 300, text(16, 0.5)))).toBe(6);
});

it.each([
  [8, 6, false],
  [7.9, 5.925, true],
])(
  'SVE-05 AK2: with text of %d units, which are %d points on paper, should call it hard to read: %s',
  (size, points, isHard) => {
    const smallest = smallestTextInPoints(drawing(400, 300, text(size))) ?? NaN;

    expect(smallest).toBeCloseTo(points, 9);
    expect(isHardToRead(smallest)).toBe(isHard);
  },
);

it('SVE-05 AK2: without any text should have nothing to warn about', () => {
  expect(smallestTextInPoints(drawing(400, 300))).toBeNull();
});

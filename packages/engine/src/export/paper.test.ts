import type { Rect } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { DrawGroup, DrawItem, LaidOutText } from '../kinds/draw-item.ts';
import type { Drawing } from './drawing.ts';
import { onOneSheet, onSeveralSheets, printScale, smallestPrintedText } from './paper.ts';
import { testMeasure } from '../test-support.ts';
import { fixedSize, layoutText } from '../text/index.ts';
import { plainParagraph } from '../text/styled.ts';

function group(bounds: Rect, items: readonly DrawItem[] = []): DrawGroup {
  return { object: 'a', matrix: [1, 0, 0, 1, 0, 0], bounds, opacity: 1, items };
}

function drawingOf(width: number, height: number, ...groups: DrawGroup[]): Drawing {
  const view = { x: 0, y: 0, width, height };
  const shown = groups.length === 0 ? [group(view)] : groups;
  return { title: null, view, groups: shown, reading: [], order: [] };
}

describe('one sheet', () => {
  it.each([
    ['a wide drawing', 4_000, 1_000, { width: 297, height: 210 }],
    ['a high drawing', 1_000, 4_000, { width: 210, height: 297 }],
  ])('SVE-09 AK2: with %s should turn the paper', (...[, width, height, paper]) => {
    expect(onOneSheet(drawingOf(width, height), 'a4').paper).toEqual(paper);
  });

  it('SVE-09 AK2: with a large drawing should fit it between the margins', () => {
    const { view, picture } = onOneSheet(drawingOf(5_540, 1_000), 'a4');

    expect(view).toEqual({ x: 0, y: 0, width: 5_540, height: 1_000 });
    expect(picture.width).toBeCloseTo(277);
    expect(picture.height).toBeCloseTo(50);
  });

  it('SVE-09 AK2: with a small drawing should not enlarge it', () => {
    expect(onOneSheet(drawingOf(96, 96), 'a4').picture.width).toBeCloseTo(25.4);
  });
});

describe('several sheets', () => {
  it('SVE-09 AK2: with a large drawing should cover it without gaps, as large as on the screen', () => {
    const sheets = onSeveralSheets(drawingOf(1_500, 700), 'a4');

    expect(sheets).toHaveLength(2);
    const [first, second] = sheets;
    if (first === undefined || second === undefined) throw new Error('A sheet is missing');
    expect(second.view.x).toBeCloseTo(first.view.width);
    expect(first.view.width + second.view.width).toBeCloseTo(1_500);
    expect(second.picture.width / second.view.width).toBeCloseTo(25.4 / 96);
  });

  it('SVE-09 AK2: with an empty part should leave out its sheet', () => {
    const corner = (x: number): DrawGroup => group({ x, y: 10, width: 100, height: 100 });

    const sheets = onSeveralSheets(drawingOf(4_000, 600, corner(10), corner(3_800)), 'a4');

    expect(sheets).toHaveLength(2);
  });

  it('SVE-09 AK2: with a drawing that fits should need only one', () => {
    expect(onSeveralSheets(drawingOf(400, 300), 'letter')).toHaveLength(1);
  });
});

it('SVE-09 AK2: with a drawing as large as on the screen should give the printer 300 dots per inch', () => {
  expect(printScale(onOneSheet(drawingOf(96, 96), 'a4'))).toBeCloseTo(300 / 96);
});

it('SVE-09 AK3: with a text made small should say how high it is on paper', () => {
  const paragraphs = [plainParagraph('Holz')];
  const box = { width: 100, height: null, align: 'start', attempts: fixedSize(20) } as const;
  const layout = layoutText(paragraphs, box, testMeasure, () => []);
  const text: LaidOutText = { paragraphs: ['Holz'], layout, boxWidth: 100 };
  const items: DrawItem[] = [{ type: 'text', color: 'ink', x: 0, y: 0, scale: 1, text }];
  const drawing = drawingOf(5_540, 1_000, group({ x: 0, y: 0, width: 9, height: 9 }, items));

  // 277 of 5,540 units, so one unit is 0.05 mm.
  expect(smallestPrintedText([onOneSheet(drawing, 'a4')])).toBeCloseTo((20 * 0.05 * 72) / 25.4);
  expect(smallestPrintedText([onOneSheet(drawingOf(100, 100), 'a4')])).toBeNull();
});

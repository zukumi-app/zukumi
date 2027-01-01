import type { Mark } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import type { DrawGroup } from '../kinds/draw-item.ts';
import { fittingLines } from '../kinds/fitting-lines.ts';
import { textSizesIn } from '../export/readability.ts';
import { toSvg } from '../export/svg.ts';
import { quietPencil } from '../test-support.ts';
import { drawText } from './draw.ts';
import { largestSizeIn, layoutText, linesHeight, NOTE_ATTEMPTS, onPixelGrid } from './layout.ts';
import { rangeRects } from './range-rects.ts';
import { type StyledParagraph, styledParagraphs } from './styled.ts';
import { box, linesOf, measure, wholeWords } from './test-support/layout.ts';

const sized = (share: number): Mark[] => [{ type: 'size', attrs: { share } }];

/** Letters of 10 are 5 wide in a line of 13. Twice as large they are 10 wide in one of 26. */
function paragraphsOf(...paragraphs: [text: string, share?: number][][]): StyledParagraph[] {
  return styledParagraphs({
    type: 'doc',
    content: paragraphs.map((parts) => ({
      type: 'paragraph',
      content: parts.map(([text, share]) => ({
        type: 'text',
        text,
        ...(share !== undefined && { marks: sized(share) }),
      })),
    })),
  });
}

const mixed = paragraphsOf([['Holz']], [['Le'], ['im', 2]], [['Rad']]);
const texts = mixed.map(({ text }) => text);

it('OBJ-01: with larger characters should make only their line higher', () => {
  const layout = layoutText(mixed, box(), measure, wholeWords);

  expect(layout.lines.map(({ top, height, fontSize }) => [top, height, fontSize])).toEqual([
    [0, 13, 10],
    [13, 26, 20],
    [39, 13, 10],
  ]);
  expect(linesHeight(layout)).toBe(52);
  expect(largestSizeIn(layout)).toBe(20);
  expect(layout.width).toBe(30);
});

it('OBJ-01: with smaller characters should keep the height of the line', () => {
  const layout = layoutText(paragraphsOf([['Holz', 0.5]]), box(), measure, wholeWords);

  expect(layout.lines).toMatchObject([{ height: 13, fontSize: 10, width: 10 }]);
});

it('OBJ-01: with larger characters should break lines where these need the room', () => {
  const paragraphs = paragraphsOf([['Holz '], ['Leim', 2]]);
  const written = ['Holz Leim'];

  const fits = layoutText(paragraphs, box({ width: 65 }), measure, wholeWords);
  const breaks = layoutText(paragraphs, box({ width: 64 }), measure, wholeWords);

  expect(linesOf(written, fits)).toEqual(['Holz Leim']);
  expect(linesOf(written, breaks)).toEqual(['Holz', 'Leim']);
});

it('NOT-02: with larger characters in a note should make all of them fit', () => {
  const note = box({ width: 168, height: 160, attempts: NOTE_ATTEMPTS });
  const plain = layoutText(paragraphsOf([['Holz']]), note, measure, wholeWords);
  const larger = layoutText(paragraphsOf([['Holz', 2]]), note, measure, wholeWords);

  expect(plain.fontSize).toBe(72);
  expect(larger.fontSize).toBeLessThan(72);
  expect(larger.overflows).toBe(false);
  expect(linesHeight(larger)).toBeLessThanOrEqual(160);
});

it('OBJ-01: with a fine pixel grid should put every line on it, one below the other', () => {
  const { lines } = onPixelGrid(
    layoutText(paragraphsOf([['a', 1.35]], [['b']], [['c']]), box(), measure, wholeWords),
    1.5,
  );

  lines.forEach(({ top, height }, index) => {
    expect(Math.abs(top * 1.5 - Math.round(top * 1.5))).toBeLessThan(1e-9);
    expect(lines[index + 1]?.top ?? top + height).toBeCloseTo(top + height);
  });
});

it('SVE-01 AK2: with larger characters should surround them as they are', () => {
  const layout = layoutText(mixed, box(), measure, wholeWords);
  const place = { paragraph: 1, start: 2, end: 4 };

  const rects = rangeRects({ paragraphs: texts, layout, boxWidth: 100 }, place, measure);

  expect(rects).toEqual([{ x: 10, y: 13, width: 20, height: 26 }]);
});

it('OBJ-01: with larger characters should draw them on one line with the others', () => {
  const layout = layoutText(mixed, box(), measure, wholeWords);
  const drawn: [text: string, y: number, font: string][] = [];
  const context = {
    ...quietPencil,
    font: '',
    fillText(text: string, _x: number, y: number) {
      drawn.push([text, y, context.font]);
    },
  };

  drawText(context, texts, layout, {
    ...{ boxWidth: 100, pixelRatio: 1, measure, hasLetters: true },
    inkOf: vi.fn(() => ''),
  });

  const [holz, le, im, rad] = drawn;
  expect(drawn).toHaveLength(4);
  expect(le?.[1]).toBe(im?.[1]);
  expect(im?.[2]).toContain('20px');
  for (const run of [holz, le, rad]) expect(run?.[2]).toContain('10px');
  expect(rad?.[1]).toBe((holz?.[1] ?? 0) + 39);
});

it('EXP-02: with larger characters should write their size into the picture', () => {
  const layout = layoutText(mixed, box(), measure, wholeWords);
  const group: DrawGroup = {
    object: 'a',
    matrix: [1, 0, 0, 1, 0, 0],
    bounds: { x: 0, y: 0, width: 100, height: 100 },
    opacity: 1,
    items: [
      {
        type: 'text',
        text: { paragraphs: texts, layout, boxWidth: 100 },
        ...{ color: 'ink', x: 0, y: 0, scale: 2 },
      },
    ],
  };

  const svg = toSvg([group], {
    view: group.bounds,
    colors: 'light',
    background: false,
    title: null,
    language: 'en',
    pictureOf: () => null,
  });

  expect(svg.match(/font-size="40"/g)).toHaveLength(1);
  expect(svg).toMatch(/font-size="40"[^>]*>im</);
});

it('EXP-06: with smaller characters should judge the picture by them', () => {
  const layout = layoutText(paragraphsOf([['Holz'], ['Leim', 0.5]]), box(), measure, wholeWords);
  const text = { paragraphs: ['HolzLeim'], layout, boxWidth: 100 };
  const item = { type: 'text', text, color: 'ink', x: 0, y: 0, scale: 1 } as const;

  const groups: DrawGroup[] = [
    {
      ...{ object: 'a', opacity: 1, items: [item] },
      ...{ matrix: [1, 0, 0, 1, 0, 0], bounds: { x: 0, y: 0, width: 1, height: 1 } },
    },
  ];

  expect(textSizesIn({ groups })).toEqual([5]);
});

it('NOT-02: with a cut text should count the height of each line', () => {
  const layout = layoutText(mixed, box(), measure, wholeWords);
  const text = { paragraphs: texts, layout, boxWidth: 100 };

  expect(fittingLines(text, 38).layout.lines).toHaveLength(1);
  expect(fittingLines(text, 39).layout.lines).toHaveLength(2);
});

import type { ParagraphAttrs } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { testMeasure } from '../test-support.ts';
import { checkAt } from './check-hit.ts';
import { fixedSize, layoutText, type TextLayout } from './layout.ts';
import { styledParagraphs } from './styled.ts';

const WIDTH = 200;

/** Lines are 13 high. The box of the first level reaches from 0 to 9, its text begins at 12.5. */
function layoutOf(...items: [text: string, attrs?: ParagraphAttrs][]): TextLayout {
  const content = items.map(([text, attrs]) => ({
    type: 'paragraph' as const,
    ...(attrs !== undefined && { attrs }),
    content: [{ type: 'text' as const, text }],
  }));
  const box = { width: WIDTH, height: null, align: 'start', attempts: fixedSize(10) } as const;
  return layoutText(styledParagraphs({ type: 'doc', content }), box, testMeasure, () => []);
}

const open = { list: 'check', level: 0, checked: false } as const;
const ticked = { list: 'check', level: 0, checked: true } as const;

describe('ticking', () => {
  const layout = layoutOf(
    ['Einkauf'],
    ['Holz', open],
    ['Leim', ticked],
    ['Uhr', { list: 'bullet', level: 0 }],
  );

  it.each([
    { where: 'the first box', point: { x: 5, y: 20 }, hit: { paragraph: 1, checked: false } },
    {
      where: 'the gap behind a box',
      point: { x: 11, y: 30 },
      hit: { paragraph: 2, checked: true },
    },
    { where: 'the text of an item', point: { x: 13, y: 20 }, hit: null },
    { where: 'text outside of lists', point: { x: 5, y: 5 }, hit: null },
    { where: 'a bullet', point: { x: 8, y: 45 }, hit: null },
    { where: 'a place above the text', point: { x: 5, y: -3 }, hit: null },
    { where: 'a place below the text', point: { x: 5, y: 60 }, hit: null },
  ])('OBJ-01 AK3: with a press on $where should find $hit', ({ point, hit }) => {
    expect(checkAt(layout, WIDTH, point)).toEqual(hit);
  });

  it('OBJ-01 AK3: with an item of two lines should only react beside the first', () => {
    const long = layoutOf(['Holz '.repeat(20).trim(), open]);

    expect(long.lines.length).toBeGreaterThan(1);
    expect(checkAt(long, WIDTH, { x: 5, y: 5 })).not.toBeNull();
    expect(checkAt(long, WIDTH, { x: 5, y: 18 })).toBeNull();
  });

  it('OBJ-01 AK3: with Arabic text should find the box at the right side', () => {
    const arabic = layoutOf(['مرحبا', open]);

    expect(checkAt(arabic, WIDTH, { x: WIDTH - 5, y: 5 })).toEqual({
      paragraph: 0,
      checked: false,
    });
    expect(checkAt(arabic, WIDTH, { x: 5, y: 5 })).toBeNull();
  });
});

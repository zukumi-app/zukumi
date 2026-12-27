import { expect, it } from 'vitest';
import { createPalette } from '../render/palette.ts';
import { testMeasure } from '../test-support.ts';
import { CanvasPainter } from './canvas-painter.ts';

const view = { x: 10, y: 20, width: 300, height: 200 };

/** A picture without any object, as the colours and areas that were filled. */
function paintNothing(scheme: 'light' | 'dark', background: boolean): unknown[] {
  const filled: unknown[] = [];
  const context = {
    fillStyle: '',
    save: () => undefined,
    restore: () => undefined,
    setTransform: () => undefined,
    fillRect(...area: number[]) {
      filled.push([this.fillStyle, ...area]);
    },
  };
  const tools = { document: {} as Document, measure: testMeasure, images: new Map() };
  new CanvasPainter({ scheme, notePaper: 'flat' }, tools).paint(
    context as unknown as CanvasRenderingContext2D,
    [],
    { view, scale: 1, background },
  );
  return filled;
}

it.each(['light', 'dark'] as const)(
  'SVE-05 AK1: with a background in %s should fill the whole picture with the colour of this board',
  (scheme) => {
    expect(paintNothing(scheme, true)).toEqual([
      [createPalette(scheme).css('canvas'), 10, 20, 300, 200],
    ]);
  },
);

it('SVE-05 AK1: with light and dark should use different backgrounds', () => {
  expect(createPalette('dark').css('canvas')).not.toBe(createPalette('light').css('canvas'));
});

it('SVE-05 AK1: without a background should fill nothing, so that what lies behind shines through', () => {
  expect(paintNothing('light', false)).toEqual([]);
});

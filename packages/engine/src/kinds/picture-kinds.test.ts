import { resizedTo, type BoardObject, type TurnedRect } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { nothingLaidOut, testObject } from '../test-support.ts';
import { viewOf } from './index.ts';
import { handlesOf, reshapingOf } from './reshaping.ts';
import { propsFor } from './reshapes.ts';

function drawn(object: BoardObject) {
  return viewOf(object).draw(object, {
    text: () => null,
    expanded: false,
    way: [],
    sizeOf: nothingLaidOut,
    height: 0,
  });
}

/** Pulls the lower right corner to a place on the board. */
function pulled(
  object: BoardObject,
  width: number,
  height: number,
  to: { x: number; y: number },
): TurnedRect {
  const box = { x: 0, y: 0, width, height, rotation: 0, turnsAround: 'center' } as const;
  return resizedTo(box, 'bottom-right', to, reshapingOf(object).limits);
}

describe('image', () => {
  const crop = { x: 0.1, y: 0, width: 0.5, height: 1 };
  const image = testObject('a', 'image', { media: 'photo', crop, width: 300, height: 200 });

  it('OBJ-07 AK2: with a cropped image should draw only the visible part', () => {
    expect(drawn(image)).toEqual([
      { type: 'image', media: 'photo', crop, width: 300, height: 200 },
    ]);
  });

  it('OBJ-07: with a corner pulled should keep the proportions', () => {
    const { width, height } = propsFor(image, pulled(image, 300, 200, { x: 600, y: 210 }));

    expect(Number(width) / Number(height)).toBeCloseTo(1.5);
  });

  it('OBJ-07: with an image should offer its corners only', () => {
    expect(handlesOf(image)).toHaveLength(4);
  });
});

describe('sticker', () => {
  const sticker = testObject('a', 'sticker', { emoji: 'thumbs_up', size: 96 });

  it('OBJ-12 AK1: with its name should draw the emoji', () => {
    expect(drawn(sticker)).toEqual([{ type: 'emoji', emoji: '👍', size: 96 }]);
  });

  it('OBJ-12 AK1: with a corner pulled far out should stop at the largest size', () => {
    const box = pulled(sticker, 96, 96, { x: 9_000, y: 9_000 });

    expect(propsFor(sticker, box)).toMatchObject({ size: 2_000 });
  });
});

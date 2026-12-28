import { distanceToShape, shapeVariants } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { nothingLaidOut, testObject } from '../test-support.ts';
import { viewOf } from './index.ts';

const sizes = [
  { width: 180, height: 120 },
  { width: 400, height: 90 },
  { width: 90, height: 300 },
];

function textBoxOf(variant: (typeof shapeVariants)[number], width: number, height: number) {
  const shape = testObject('a', 'shape', { variant, width, height });
  return viewOf(shape).textBox(shape, 'text', [], { sizeOf: nothingLaidOut });
}

describe('text within shapes', () => {
  it.each(shapeVariants)(
    'OBJ-03 AK1: with a %s of any size should keep text within its outline',
    (variant) => {
      const distances = sizes.flatMap(({ width, height }) => {
        const { x, y, width: textWidth, height: textHeight } = textBoxOf(variant, width, height);
        const [right, bottom] = [x + textWidth, y + (textHeight ?? 0)];
        return [
          { x, y },
          { x: right, y },
          { x: right, y: bottom },
          { x, y: bottom },
        ].map((corner) => distanceToShape(variant, width, height, corner));
      });

      expect(Math.max(...distances)).toBeLessThanOrEqual(0);
    },
  );

  it('OBJ-03 AK1: with a diamond should leave the text nearly half of its width', () => {
    const { width } = textBoxOf('diamond', 180, 140);

    expect(width).toBe(86);
  });

  it.each(shapeVariants)(
    'OBJ-14 AK11: with a long text in a %s should make it exactly as high as that needs',
    (variant) => {
      const text = { width: 60, height: 200 };
      const shape = testObject('a', 'shape', { variant, width: 180, height: 120 });
      const view = viewOf(shape);

      const { height = 0 } = view.measure?.(shape, () => text) ?? {};

      const room = view.textBox(shape, 'text', [], { sizeOf: () => text }).height ?? 0;
      expect(height).toBeGreaterThan(200);
      expect(room - text.height).toBeGreaterThanOrEqual(0);
      expect(room - text.height).toBeLessThan(1);
    },
  );

  it('OBJ-14 AK11: with a text that fits should keep the height somebody has chosen', () => {
    const shape = testObject('a', 'shape', { variant: 'cylinder', width: 180, height: 300 });

    const size = viewOf(shape).measure?.(shape, () => ({ width: 60, height: 100 }));

    expect(size).toEqual({ width: 180, height: 300 });
  });

  it.each(shapeVariants)('OBJ-14 AK3: with a new %s should have room for a line', (variant) => {
    const { width, height } = textBoxOf(variant, 180, 120);

    expect(width).toBeGreaterThan(50);
    expect(height).toBeGreaterThan(24);
  });
});

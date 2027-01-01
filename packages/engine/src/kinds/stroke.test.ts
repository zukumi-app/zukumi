import { encodeStroke, type BoardObject, type StrokePoint } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { mixed, nothingLaidOut, TestDocument, testObject } from '../test-support.ts';
import { viewOf } from './index.ts';

const line: readonly StrokePoint[] = [
  { x: 0, y: 0, pressure: 0.5 },
  { x: 100, y: 0, pressure: 0.5 },
];

function stroke(props: Parameters<typeof testObject<'stroke'>>[2] = {}): BoardObject {
  const points = encodeStroke(line, { x: 0, y: 0 });
  return testObject('a', 'stroke', { points, width: 8, ...props });
}

function drawn(object: BoardObject) {
  return viewOf(object).draw(object, {
    text: () => null,
    expanded: false,
    way: [],
    sizeOf: nothingLaidOut,
    height: 0,
  })[0];
}

describe('stroke', () => {
  it('OBJ-06 AK3: with a marker should let through what lies below, and with a pen cover it', () => {
    const [marker, pen] = [
      drawn(stroke({ tool: 'marker', color: 'green' })),
      drawn(stroke({ tool: 'pen', color: 'green' })),
    ];

    expect(marker).toMatchObject({ type: 'ribbon', isMarker: true, color: 'marker-green' });
    expect(pen).toMatchObject({ type: 'ribbon', isMarker: false, color: 'line-green' });
  });

  it('OBJ-06: with a mixed colour should keep it for both tools', () => {
    const color = mixed('1a2b3c');

    expect(drawn(stroke({ tool: 'marker', color }))).toMatchObject({
      color: `marker-${mixed('1a2b3c')}`,
    });
    expect(drawn(stroke({ tool: 'pen', color }))).toMatchObject({
      color: `line-${mixed('1a2b3c')}`,
    });
  });

  it.each([
    { at: { x: 50, y: 3 }, isHit: true },
    { at: { x: 50, y: 20 }, isHit: false },
    { at: { x: 130, y: 0 }, isHit: false },
  ])('OBJ-06: with the point $at should hit the line: $isHit', ({ at, isHit }) => {
    const object = stroke();

    const hit = viewOf(object).hit(object, at, 2, {
      width: 0,
      height: 0,
      way: [],
      sizeOf: nothingLaidOut,
    });

    expect(hit !== null).toBe(isHit);
  });

  it('ZFL-04: with a horizontal line should have room around it to be selected', () => {
    const scene = new Scene((error) => {
      throw error;
    });

    scene.load(new TestDocument(stroke({ x: 30, y: 40 })));

    const { rect, matrix } = scene.get('a') ?? {};
    expect(rect?.height).toBeGreaterThan(8);
    expect(rect?.y).toBeLessThan(36);
    expect(matrix?.slice(4)).toEqual([30, 40]);
  });
});

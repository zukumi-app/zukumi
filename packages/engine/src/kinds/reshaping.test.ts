import type { ObjectKind, Point, TurnedRect } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { cornerLimitsOf, factorsOf, handlesOf } from './reshaping.ts';
import { propsFor, propsScaled } from './reshapes.ts';

const box: TurnedRect = {
  x: 10,
  y: 20,
  width: 300,
  height: 100,
  rotation: 30,
  turnsAround: 'center',
};
const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
const sides = ['top', 'right', 'bottom', 'left'];

describe('handles', () => {
  it.each([
    { kind: 'note', handles: corners },
    { kind: 'shape', handles: [...corners, ...sides] },
    { kind: 'frame', handles: [...corners, ...sides] },
    { kind: 'image', handles: corners },
    { kind: 'text', handles: [...corners, 'left', 'right'] },
    { kind: 'connector', handles: [] },
  ] satisfies { kind: ObjectKind; handles: string[] }[])(
    'NOT-03 AK1, OBJ-14 AK4, ZFL-06 AK1: with a $kind should offer $handles.length',
    ({ kind, handles }) => {
      expect(new Set(handlesOf(testObject('a', kind)))).toEqual(new Set(handles));
    },
  );
});

describe('properties for a new size', () => {
  it('ZFL-06 AK1: with a shape should set its sides and its angle', () => {
    expect(propsFor(testObject('a', 'shape'), box)).toEqual({
      x: 10,
      y: 20,
      width: 300,
      height: 100,
      rotation: 30,
    });
  });

  it('OBJ-02: with a text made wider should keep that width from now on', () => {
    const props = propsFor(testObject('a', 'text', { width: 80, sizing: 'auto' }), box);

    expect(props).toMatchObject({ width: 300, sizing: 'fixed' });
  });

  it('OBJ-02: with a text only turned should let it go on growing with its content', () => {
    const props = propsFor(testObject('a', 'text', { width: 300, sizing: 'auto' }), box);

    expect(props).toEqual({ x: 10, y: 20, rotation: 30 });
  });

  it('OBJ-02: with a corner of a text dragged should scale its letters and go on growing', () => {
    const text = testObject('a', 'text', { width: 100, sizing: 'auto', fontSize: 24 });
    const larger = { ...box, width: 150, height: 46.5 };

    const props = propsFor(text, larger, { width: 100, height: 31 });

    expect(props).toEqual({ x: 10, y: 20, rotation: 30, width: 150, fontSize: 36 });
  });

  it('OBJ-02: with a corner of a text dragged far should keep to the sizes there are', () => {
    const text = testObject('a', 'text', { fontSize: 40 });

    const { keepsRatio, least, most } = cornerLimitsOf(text, box);

    expect(keepsRatio).toBe(true);
    expect([least.width, most.width]).toEqual([60, 3000]);
  });

  it('with a frame should leave out the angle, which it does not have', () => {
    expect(propsFor(testObject('a', 'frame'), box)).not.toHaveProperty('rotation');
  });
});

describe('scaling together with other objects', () => {
  const upright: TurnedRect = { ...box, rotation: 0 };
  /** Twice as large, away from the origin. */
  const doubled = { factor: 2, place: ({ x, y }: Point) => ({ x: 2 * x, y: 2 * y }) };

  it('ZFL-06 AK2: with a note should change its scale and keep its format', () => {
    const square = { ...upright, width: 200, height: 200 };

    const props = propsScaled(testObject('a', 'note'), square, doubled);

    expect(props).toEqual({ x: 20, y: 40, rotation: 0, scale: 2 });
  });

  it('ZFL-06 AK2: with a turned shape should keep its angle and scale its middle away', () => {
    const props = propsScaled(testObject('a', 'shape'), box, doubled);

    // The middle was at 160, 70.
    expect(props).toEqual({ x: 20, y: 40, width: 600, height: 200, rotation: 30 });
  });

  it('with a text should scale its letters as well, so that it breaks the same way', () => {
    const text = testObject('a', 'text', { width: 81.5, sizing: 'auto', fontSize: 24 });
    const own = { ...upright, width: 81.5, turnsAround: 'origin' } as const;

    const fontSize: unknown = expect.closeTo(26.4, 9);

    const props = propsScaled(text, own, { ...doubled, factor: 1.1 });

    expect(props).toMatchObject({
      x: 20,
      y: 40,
      width: 90,
      fontSize,
    });
    expect(props).not.toHaveProperty('sizing');
  });

  it('with a connector should only bring its free end along', () => {
    const start = { object: 'b', anchor: null, x: 1, y: 1 };
    const end = { object: null, anchor: null, x: 5, y: 7 };

    const props = propsScaled(testObject('a', 'connector', { start, end }), upright, doubled);

    expect(props).toEqual({ end: { ...end, x: 10, y: 14 } });
  });

  it('NOT-03 AK2: with a note should stop at the scales it may have', () => {
    const note = testObject('a', 'note', { scale: 2 });
    const own = { ...upright, width: 400, height: 400 };

    const { least, most } = factorsOf(note, own);

    expect([least, most]).toEqual([expect.closeTo(0.15, 9), expect.closeTo(2, 9)]);
  });
});

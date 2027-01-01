import type { BoardObject, ObjectKind, Point, TurnedRect } from '@zukumi/model';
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
const upright: TurnedRect = { ...box, rotation: 0 };
/** Twice as large, away from the origin. */
const doubled = { factor: 2, place: ({ x, y }: Point) => ({ x: 2 * x, y: 2 * y }) };
const sides = ['top', 'right', 'bottom', 'left'];

describe('handles', () => {
  it.each([
    { kind: 'note', handles: [...corners, 'left', 'right'] },
    { kind: 'pad', handles: ['left', 'right'] },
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

  it.each([
    { kind: 'note', height: 280 },
    { kind: 'pad', height: 291.2 },
  ] as const)(
    'NOT-03 AK4, NOT-09 AK5: with a $kind made wider should change its format and keep its scale',
    ({ kind, height }) => {
      const object = testObject('a', kind, { scale: 1.4, format: 'normal' });

      const props = propsFor(object, { ...box, rotation: 0, width: 476, height });

      expect({ ...object.props, ...props }).toEqual({
        ...object.props,
        ...{ x: 10, y: 20, format: 'wide', scale: 1.4 },
      });
    },
  );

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

it('NOT-09 AK5: with a pad, which only moves along, should allow every factor', () => {
  expect(factorsOf(testObject('a', 'pad'), box)).toEqual({ least: 0, most: Infinity });
});

describe('scaling together with other objects', () => {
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

    const props = propsScaled(text, own, { ...doubled, factor: 1.1 });

    // As wide as letters of 26 need it, not those of 26.4.
    expect(props).toMatchObject({ x: 20, y: 40, width: 89, fontSize: 26 });
    expect(props).not.toHaveProperty('sizing');
  });

  it('with a connector should only bring its free end along', () => {
    const start = { object: 'b', anchor: null, x: 1, y: 1 };
    const end = { object: null, anchor: null, x: 5, y: 7 };

    const props = propsScaled(testObject('a', 'connector', { start, end }), upright, doubled);

    expect(props).toEqual({ end: { ...end, x: 10, y: 14 } });
  });

  it.each([
    { name: 'a narrow column', width: 60, height: 120, least: 0.8 },
    { name: 'a low row', width: 240, height: 40, least: 0.8 },
    { name: 'a column already too narrow', width: 30, height: 120, least: 1 },
  ])('OBJ-08 AK5: with $name should keep every cell readable', ({ width, height, least }) => {
    const table = testObject('a', 'table', {
      fontSize: 26,
      'rows/00000000-0000-4000-8000-000000000001': { rank: 'V00001', height },
      'columns/00000000-0000-4000-8000-000000000002': { rank: 'V00001', width },
    });

    expect(factorsOf(table, { ...upright, width, height }).least).toBeCloseTo(least, 9);
  });

  it('NOT-03 AK2: with a note should stop at the scales it may have', () => {
    const note = testObject('a', 'note', { scale: 2 });
    const own = { ...upright, width: 400, height: 400 };

    const { least, most } = factorsOf(note, own);

    expect([least, most]).toEqual([expect.closeTo(0.15, 9), expect.closeTo(2, 9)]);
  });
});

describe('scaling a table with a large cell', () => {
  const [row, column] = [
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
  ];
  const bold = [{ type: 'bold' as const }];
  const tableWith = (height: number): BoardObject =>
    testObject('a', 'table', {
      fontSize: 26,
      ...{ [`rows/${row}`]: { rank: 'V00000', height } },
      ...{ [`columns/${column}`]: { rank: 'V00000', width: 300 } },
      ...{ [`looks/${row}`]: { [column]: { fontSize: 64, marks: bold } } },
    });

  it('OBJ-08 AK6: should scale the cell as much as the others', () => {
    const props = propsScaled(tableWith(100), upright, { ...doubled, factor: 0.5 });

    expect(props).toMatchObject({
      fontSize: 13,
      [`looks/${row}`]: { [column]: { fontSize: 32, marks: bold } },
    });
  });

  it('OBJ-08 AK6: should only give whole sizes', () => {
    const props = propsScaled(tableWith(100), upright, { ...doubled, factor: 1.1 });

    expect(props).toMatchObject({
      fontSize: 29,
      [`looks/${row}`]: { [column]: { fontSize: 70, marks: bold } },
    });
  });

  it.each([
    { name: 'the smallest letters', height: 200, expected: 8 / 26 },
    { name: 'a low row', height: 100, expected: 32 / 100 },
  ])('OBJ-08 AK6: should stop where $name or the largest letters may go no further', (each) => {
    const { least, most } = factorsOf(tableWith(each.height), upright);

    expect([least, most]).toEqual([each.expected, 400 / 64]);
  });
});

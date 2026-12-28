import { describe, expect, it } from 'vitest';
import { lengths } from './kinds/definition.ts';
import type { BoardObject, BoardState } from './objects.ts';
import { sheetOperations } from './reveal.ts';
import { applyServerChange } from './server-change.ts';
import { boardState, shapeObject, testId } from './test-support/factories.ts';
import {
  area,
  frame,
  frameObject,
  heightOf,
  look,
  overlapping,
  rectsOf,
  serverChange,
  sheetObject,
} from './test-support/revealing.ts';

const id = testId(0x50);
const anyText: unknown = expect.any(String);

function put(
  objects: BoardObject[],
  place: { x: number; y: number },
  where = area,
): ReturnType<typeof sheetOperations> & { state: BoardState } {
  const state = boardState(objects);
  const planned = sheetOperations(state, where, { id, place, look });
  return { ...planned, state: applyServerChange(state, planned.operations, serverChange).state };
}

describe('a sheet', () => {
  it('WRK-04 AK11: with a frame that is as high as it can be should still find a place', () => {
    const full = { x: 0, y: 0, width: 1_000, height: lengths.max };
    const cover = shapeObject(testId(2), { width: 1_000, height: lengths.max });
    const state = boardState([frameObject(full), cover]);

    const planned = sheetOperations(
      state,
      { frame, rect: full },
      { id, place: { x: 10, y: 10 }, look },
    );

    const after = applyServerChange(state, planned.operations, serverChange).state;
    expect(heightOf(planned.area)).toBe(lengths.max);
    expect(after.objects.get(id)?.props).toMatchObject({ y: lengths.max, parent: frame });
  });

  it('WRK-04 AK4: should carry nothing but place and look', () => {
    const { state } = put([], { x: 40, y: 50 });

    const sheet = state.objects.get(id);
    expect(sheet?.texts).toEqual({});
    expect(sheet?.props).toEqual({
      ...{ x: 40, y: 50, order: anyText, parent: null },
      ...{ groups: [], locked: true, protected: false, format: 'normal', scale: 1, color: 'mint' },
    });
  });

  it('WRK-04 AK8: with a place outside of the area should lie at the nearest free one', () => {
    const { place } = put([], { x: 9_000, y: 300 });

    expect(place).toEqual({ x: 800, y: 300 });
  });

  it('WRK-04 AK8: with a taken place should lie next to it', () => {
    const { state } = put([sheetObject(testId(0x51), 400, 300)], { x: 400, y: 300 });

    expect(overlapping(rectsOf(state, 'hidden_sheet'))).toBe(0);
  });

  it('with its own place should not move away from itself', () => {
    const { place } = put([sheetObject(id, 400, 300)], { x: 410, y: 300 });

    expect(place).toEqual({ x: 410, y: 300 });
  });

  it('WRK-04 AK8: with a frame below the whole area should not take it for something in the way', () => {
    const around = frameObject({ x: -50, y: -50, width: 1_100, height: 800 });

    const { place } = put([around], { x: 400, y: 300 });

    expect(place).toEqual({ x: 400, y: 300 });
  });

  it('WRK-04 AK11: with something across the lower edge of a full area should still lie below it', () => {
    const small = { rect: { x: 0, y: 0, width: 220, height: 220 }, frame: null };
    const across = shapeObject(testId(0x51), { x: -10, y: 0, width: 300, height: 900 });

    const { place } = put([across], { x: 0, y: 0 }, small);

    expect(place.y).toBe(220);
  });
});

describe('a sheet', () => {
  it('WRK-04 AK11: with a full area should get a new row', () => {
    const small = { rect: { x: 0, y: 0, width: 220, height: 220 }, frame: null };

    const { state, area: grown } = put([sheetObject(testId(0x51), 0, 0)], { x: 0, y: 0 }, small);

    expect(heightOf(grown)).toBeGreaterThan(220);
    expect(overlapping(rectsOf(state, 'hidden_sheet'))).toBe(0);
  });
});

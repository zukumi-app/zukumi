import { describe, expect, it } from 'vitest';
import { revealBeside, sheetOperations } from './reveal.ts';
import type { RoundArea } from './rules/round.ts';
import { applyServerChange } from './server-change.ts';
import { boardState, noteObject, shapeObject, testId } from './test-support/factories.ts';
import {
  frame,
  frameObject,
  look,
  many,
  overlapping,
  rectsOf,
  reveal,
  revealed,
  serverChange,
  sheetObject,
} from './test-support/revealing.ts';

const everywhere: RoundArea = { rect: null, frame: null, from: { x: 0, y: 0 } };
const far = { x: 40_000, y: -9_000 };

describe('on the whole board', () => {
  it('WRK-04 AK4: with a new note anywhere should lay its sheet where the person wants it', () => {
    const request = { id: testId(5), place: far, look };

    const { place, area: used } = sheetOperations(boardState([]), everywhere, request);

    expect([place, used]).toEqual([far, everywhere]);
  });

  it('WRK-06 AK6: with something open in the way should lay the sheet right beside it', () => {
    const open = noteObject(testId(2), far);
    const request = { id: testId(5), place: far, look };

    const { operations, place } = sheetOperations(boardState([open]), everywhere, request);

    expect(operations).toHaveLength(1);
    expect(
      overlapping([{ ...place, width: 200, height: 200 }, ...rectsOf(boardState([open]))]),
    ).toBe(0);
    expect(Math.hypot(place.x - far.x, place.y - far.y)).toBeLessThan(400);
  });

  it('WRK-04 AK4: with everything around covered should lay the sheet where the person wants it', () => {
    const covering = { x: -10_000, y: -10_000, width: 20_000, height: 20_000 };
    const board = boardState([shapeObject(testId(2), covering)]);
    const request = { id: testId(5), place: { x: 10, y: 20 }, look };

    expect(sheetOperations(board, everywhere, request).place).toEqual({ x: 10, y: 20 });
  });

  it('WRK-06 AK6: with sheets should show every note where its sheet lies', () => {
    const [here, there] = [revealed(1, { place: far }), revealed(2)];
    const sheets = [sheetObject(here.id, far.x, far.y), sheetObject(there.id, 0, 0)];

    const { state } = reveal(sheets, [here, there], everywhere);

    expect(state.objects.get(here.id)).toMatchObject({ kind: 'note', props: far });
    expect(state.objects.get(there.id)).toMatchObject({ kind: 'note', props: { x: 0, y: 0 } });
  });

  it('WRK-05 AK3, WRK-06 AK6: with only the number known should lay the notes in rows and move nothing open', () => {
    const open = [0, 1, 2].map((index) =>
      noteObject(testId(20 + index), { x: index * 300, y: 250 }),
    );

    const { state, area: used } = reveal(open, many(30), everywhere);

    const rects = rectsOf(state);
    expect(rects).toHaveLength(33);
    expect(overlapping(rects)).toBe(0);
    expect(open.map(({ id }) => state.objects.get(id)?.props)).toEqual(
      open.map(({ props }) => props),
    );
    expect(used).toEqual(everywhere);
  });
});

describe('on the whole board', () => {
  it('WRK-06 AK6: with only the number known should lay the notes in even rows and columns', () => {
    const { state } = reveal([], many(12), everywhere);

    const rects = rectsOf(state);
    const [columns, rows] = [
      [...new Set(rects.map(({ x }) => x))].toSorted((a, b) => a - b),
      [...new Set(rects.map(({ y }) => y))].toSorted((a, b) => a - b),
    ];
    const steps = (places: readonly number[]): Set<number> =>
      new Set(places.slice(1).map((place, index) => place - (places[index] ?? 0)));
    expect(columns.length * rows.length).toBeLessThanOrEqual(16);
    expect([columns.length, rows.length].every((count) => count > 1)).toBe(true);
    expect([steps(columns).size, steps(rows).size]).toEqual([1, 1]);
  });

  it.each([1, 2, 8])(
    'WRK-05 AK3: with %i notes and only their number known should not tell where somebody has written',
    (count) => {
      const [near, distant] = [{ x: 100, y: 100 }, far].map((place) => {
        const notes = [revealed(0, { place }), ...many(count).slice(1)];
        return rectsOf(reveal([], notes, everywhere).state);
      });

      expect(near).toHaveLength(count);
      expect(distant).toEqual(near);
    },
  );

  it('WRK-05 AK3: with a board that was empty should lay the notes around its middle', () => {
    const { state } = reveal([], many(10), { ...everywhere, from: null });

    const rects = rectsOf(state);
    const [left, top] = [
      Math.min(...rects.map(({ x }) => x)),
      Math.min(...rects.map(({ y }) => y)),
    ];
    const right = Math.max(...rects.map(({ x, width }) => x + width));
    const bottom = Math.max(...rects.map(({ y, height }) => y + height));
    expect([left + right, top + bottom]).toEqual([0, 0]);
  });

  it('WRK-05 AK4: with notes in a frame should keep them there', () => {
    const inner = frameObject({ x: 0, y: 0, width: 1_000, height: 700 });
    const [inside, outside] = [
      revealed(1, { place: { x: 100, y: 100 } }),
      revealed(2, { place: { x: 5_000, y: 100 } }),
    ];

    const { state } = reveal([inner], [inside, outside], everywhere);

    expect(state.objects.get(inside.id)?.props.parent).toBe(frame);
    expect(state.objects.get(outside.id)?.props.parent).toBeNull();
  });
});

describe('on the whole board', () => {
  it('with the last resort should lay the notes beside everything else', () => {
    const open = noteObject(testId(2), { x: 9_000, y: 0 });

    const { operations } = revealBeside(boardState([open]), everywhere, many(2));

    const { state } = applyServerChange(boardState([open]), operations, serverChange);
    const places = [...state.objects.values()].filter(({ id }) => id !== open.id);
    expect(places.every(({ props }) => props.x > 9_200)).toBe(true);
  });
});

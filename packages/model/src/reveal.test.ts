import { describe, expect, it } from 'vitest';
import type { Id } from './base.ts';
import { lengths } from './kinds/definition.ts';
import { withProps } from './object-changes.ts';
import { frameFinder, revealBeside } from './reveal.ts';
import { applyServerChange } from './server-change.ts';
import {
  alice,
  boardState,
  noteObject,
  objectOf,
  shapeObject,
  testId,
} from './test-support/factories.ts';
import {
  area,
  frame,
  frameObject,
  heightOf,
  look,
  many,
  overlapping,
  rectsOf,
  reveal,
  revealed,
  serverChange,
  sheetObject,
} from './test-support/revealing.ts';

describe('revealing', () => {
  it('WRK-06: with a sheet, which nobody may move, should show a note everybody may move', () => {
    const note = revealed(1);

    const { state } = reveal([sheetObject(note.id, 300, 200)], [note]);

    const props = state.objects.get(note.id)?.props;
    expect(props).toMatchObject({ x: 300, y: 200, locked: false, protected: false });
  });

  it('WRK-06 AK6: with 75 notes in a small area should let none cover another', () => {
    const { state } = reveal([], many(75));

    const rects = rectsOf(state);
    expect(rects).toHaveLength(75);
    expect(overlapping(rects)).toBe(0);
  });

  it('WRK-06 AK6: with open objects in the area should place the notes around them', () => {
    const open = noteObject(testId(2), { x: 100, y: 100 });

    const { state } = reveal([open], many(12));

    expect(overlapping(rectsOf(state))).toBe(0);
    expect(state.objects.get(open.id)?.props).toMatchObject({ x: 100, y: 100 });
  });

  it('WRK-06 AK6: with sheets should leave the notes where the sheets have been', () => {
    const id = testId(0x1000);

    const { state } = reveal([sheetObject(id, 333, 222)], many(3));

    expect(state.objects.get(id)).toMatchObject({
      kind: 'note',
      props: { x: 333, y: 222, author: alice, color: 'mint' },
    });
    expect(overlapping(rectsOf(state))).toBe(0);
  });

  it('WRK-06 AK4: with a sheet beyond the edge of the board should still show its note', () => {
    const id = testId(0x1000);

    const { state } = reveal([sheetObject(id, 0, 10_000_100)], many(1));

    expect(state.objects.get(id)).toMatchObject({ kind: 'note', props: { y: 10_000_000 } });
  });

  it('WRK-06 AK2: with a sheet whose note stayed empty should take the sheet away', () => {
    const { state } = reveal([sheetObject(testId(5), 0, 0)], []);

    expect(state.objects.size).toBe(0);
  });
});

describe('revealing', () => {
  it('WRK-04 AK11: with too little room should lengthen the frame and move what lies below', () => {
    const below = noteObject(testId(2), { x: 0, y: 800 });
    const where = { ...area, frame };

    const { state, area: grown } = reveal([frameObject(area.rect), below], many(40), where);

    const [size] = rectsOf(state, 'frame');
    const notes = rectsOf(state).filter(({ y }) => y < heightOf(grown));
    const lowest = Math.max(...notes.map(({ y, height }) => y + height));
    expect(size?.height).toBe(heightOf(grown));
    expect(lowest).toBeLessThanOrEqual(heightOf(grown));
    expect(state.objects.get(below.id)?.props.y).toBe(800 + heightOf(grown) - 700);
  });

  it('ZFL-09 AK2, WRK-04 AK11: with everything protected should only lengthen the frames and move what lies below', () => {
    const outer = testId(9);
    const objects = [
      frameObject({ x: -50, y: -50, width: 1_100, height: 800 }, outer),
      frameObject(area.rect, frame, outer),
      noteObject(testId(20), { x: 0, y: 800 }),
      noteObject(testId(21), { x: 2_000, y: 0 }),
    ].map((object) => withProps(object, { protected: true, locked: true }));

    const { state, area: grown } = reveal(objects, many(40), { ...area, frame });

    const by = heightOf(grown) - 700;
    expect(by).toBeGreaterThan(0);
    expect(objects.map(({ id }) => state.objects.get(id)?.props)).toEqual(
      [{ height: 800 + by }, { height: 700 + by }, { y: 800 + by }, {}].map((change, index) => ({
        ...objects[index]?.props,
        ...change,
      })),
    );
  });

  it('WRK-04 AK11: with a frame within another one should lengthen both', () => {
    const outer = testId(9);
    const objects = [
      frameObject({ x: -50, y: -50, width: 1_100, height: 800 }, outer),
      frameObject(area.rect, frame, outer),
    ];

    const { state, area: grown } = reveal(objects, many(40), { ...area, frame });

    expect(state.objects.get(outer)?.props).toMatchObject({
      height: 800 + heightOf(grown) - 700,
    });
  });
});

describe('revealing', () => {
  it.each([
    ['with room left in its row', 800],
    ['that ends with its row', 750],
  ])(
    'WRK-04 AK11: with a frame %s should lengthen this row and move the next one',
    (_case, size) => {
      const [upper, lower] = [`lanes/${testId(0x91)}`, `lanes/${testId(0x92)}`];
      const lanes = withProps(objectOf('lanes', testId(9), { x: -50, y: -50, length: 1_100 }), {
        [upper]: { rank: 'V00000', size },
        [lower]: { rank: 'V00001', size: 300 },
      });
      const next = noteObject(testId(20), { x: 0, y: size, parent: lanes.id });
      const below = noteObject(testId(21), { x: 0, y: 2_000 });
      const objects = [lanes, frameObject(area.rect, frame, lanes.id), next, below];

      const { state, area: grown } = reveal(objects, many(40), { ...area, frame });

      const by = heightOf(grown) - 700;
      expect(by).toBeGreaterThan(0);
      expect(state.objects.get(frame)?.props).toMatchObject({ height: 700 + by });
      expect(state.objects.get(lanes.id)?.props).toMatchObject({
        [upper]: { size: size + by },
        [lower]: { size: 300 },
      });
      expect([next, below].map(({ id }) => state.objects.get(id)?.props.y)).toEqual([
        size + by,
        2_000 + by,
      ]);
    },
  );

  it('WRK-04 AK11: with a frame in a column should lengthen all columns', () => {
    const lanes = withProps(
      objectOf('lanes', testId(9), { x: -50, y: -50, direction: 'columns', length: 800 }),
      { [`lanes/${testId(0x91)}`]: { rank: 'V00000', size: 1_100 } },
    );
    const objects = [lanes, frameObject(area.rect, frame, lanes.id)];

    const { state, area: grown } = reveal(objects, many(40), { ...area, frame });

    expect(state.objects.get(lanes.id)?.props).toEqual({
      ...lanes.props,
      length: 800 + heightOf(grown) - 700,
    });
  });
});

describe('revealing', () => {
  it('WRK-04 AK11: with a frame in lanes within another frame should lengthen all three', () => {
    const lane = `lanes/${testId(0x91)}`;
    const outer = testId(8);
    const lanes = withProps(
      objectOf('lanes', testId(9), { x: -50, y: -50, length: 1_100, parent: outer }),
      { [lane]: { rank: 'V00000', size: 800 } },
    );
    const objects = [
      frameObject({ x: -100, y: -100, width: 1_200, height: 900 }, outer),
      lanes,
      frameObject(area.rect, frame, lanes.id),
    ];

    const { state, area: grown } = reveal(objects, many(40), { ...area, frame });

    const by = heightOf(grown) - 700;
    expect(state.objects.get(lanes.id)?.props).toMatchObject({ [lane]: { size: 800 + by } });
    expect(state.objects.get(outer)?.props).toMatchObject({ height: 900 + by });
  });

  it('WRK-04 AK11: with a frame that is as high as it can be should lay the notes below its content', () => {
    const full = { x: 0, y: 0, width: 1_000, height: lengths.max };
    const cover = shapeObject(testId(2), { width: 1_000, height: lengths.max });
    const below = noteObject(testId(3), { x: 0, y: lengths.max });

    const { state, area: grown } = reveal([frameObject(full), cover, below], many(8), {
      frame,
      rect: full,
    });

    const notes = rectsOf(state);
    expect(state.objects.get(frame)?.props).toMatchObject({ height: lengths.max });
    expect(heightOf(grown)).toBe(lengths.max);
    expect(notes).toHaveLength(9);
    expect(notes.every(({ y }) => y >= lengths.max)).toBe(true);
    expect(overlapping(notes)).toBe(0);
  });

  it.each(['rows', 'columns'] as const)(
    'WRK-04 AK11: with %s that are as long as they can be should lengthen only the frame in them',
    (direction) => {
      const lane = { rank: 'V00000', size: lengths.max };
      const lanes = withProps(
        objectOf('lanes', testId(9), { x: -50, y: -50, direction, length: lengths.max }),
        { [`lanes/${testId(0x91)}`]: lane },
      );
      const objects = [lanes, frameObject(area.rect, frame, lanes.id)];

      const { state, area: grown } = reveal(objects, many(40), { ...area, frame });

      expect(state.objects.get(lanes.id)?.props).toEqual(lanes.props);
      expect(heightOf(grown)).toBeGreaterThan(700);
    },
  );
});

describe('revealing', () => {
  it('WRK-04 AK11: with an area at the edge of the board should keep every note on it', () => {
    const corner = { x: 9_999_900, y: 9_999_900 };
    const rect = { ...corner, width: 1_000, height: 240 };

    const { state } = reveal([noteObject(testId(2), corner)], many(9), { frame: null, rect });

    const places = [...state.objects.values()].flatMap(({ props }) => [props.x, props.y]);
    expect(places).toHaveLength(20);
    expect(Math.max(...places)).toBeLessThanOrEqual(10_000_000);
  });

  it('WRK-04 AK11: with a note of the round below its frame should move it down along with the rest', () => {
    const below = revealed(100);
    const objects = [frameObject(area.rect), sheetObject(below.id, 0, 800)];

    const { state, area: grown } = reveal(objects, [below, ...many(40)], { ...area, frame });

    expect(state.objects.get(below.id)?.props.y).toBe(800 + heightOf(grown) - 700);
  });

  it('WRK-04 AK11: with a connector between objects below should let it follow them', () => {
    const [left, right] = [testId(20), testId(21)];
    const at = (object: Id) => ({ object, anchor: null, x: 0, y: 800 });
    const connector = objectOf('connector', testId(22), { start: at(left), end: at(right) });
    const objects = [
      frameObject(area.rect),
      noteObject(left, { x: 0, y: 800 }),
      noteObject(right, { x: 500, y: 800 }),
      connector,
    ];

    const { state } = reveal(objects, many(40), { ...area, frame });

    expect(state.objects.get(left)?.props.y).toBeGreaterThan(800);
    expect(state.objects.get(connector.id)).toEqual(connector);
  });

  it('with the frame of the round gone should show the notes where it has been', () => {
    const { state, area: used } = reveal([], many(12), { ...area, frame });

    const rects = rectsOf(state);
    expect(used.rect).toEqual(area.rect);
    expect(rects).toHaveLength(12);
    expect(overlapping(rects)).toBe(0);
    expect(rects.every(({ x, y }) => x >= 0 && x <= 1_000 && y >= 0 && y <= 700)).toBe(true);
  });
});

describe('revealing', () => {
  it('with notes in different frames should keep each in its own', () => {
    const [left, right] = [testId(7), testId(8)];
    const objects = [
      frameObject({ x: 0, y: 0, width: 450, height: 600 }, left),
      frameObject({ x: 500, y: 0, width: 450, height: 600 }, right),
    ];
    const notes = [
      revealed(0, { place: { x: 100, y: 100 } }),
      revealed(1, { place: { x: 600, y: 100 } }),
    ];

    const { state } = reveal(objects, notes);

    expect(notes.map(({ id }) => state.objects.get(id)?.props.parent)).toEqual([left, right]);
    expect(state.objects.get(notes[1]?.id ?? '')?.props.x).toBeGreaterThanOrEqual(500);
  });

  it('WRK-05 AK3: with the same notes in another order should only swap their places', () => {
    const notes = many(9);

    const [first, second] = [notes, notes.toReversed()].map((each) =>
      rectsOf(reveal([], each).state),
    );

    expect(new Set(second?.map(({ x, y }) => `${String(x)}/${String(y)}`))).toEqual(
      new Set(first?.map(({ x, y }) => `${String(x)}/${String(y)}`)),
    );
  });

  it('WRK-06 AK4: with the last resort should place everything beside the content', () => {
    const open = noteObject(testId(2), { x: 3_000, y: 0 });
    const state = boardState([open, sheetObject(testId(0x1000), 0, 0)]);

    const { operations } = revealBeside(state, area, many(30));

    const after = applyServerChange(state, operations, serverChange).state;
    const notes = rectsOf(after).filter(({ x }) => x > 3_100);
    expect(notes).toHaveLength(30);
    expect(rectsOf(after, 'hidden_sheet')).toEqual([]);
    expect(overlapping(notes)).toBe(0);
  });
});

it('with a note reaching over the edge of an inner frame should belong to the outer one', () => {
  const inner = testId(9);
  const objects = new Map(
    [
      frameObject(area.rect),
      frameObject({ x: 0, y: 0, width: 250, height: 250 }, inner, frame),
    ].map((object) => [object.id, object]),
  );
  const frameOf = frameFinder(objects, { ...area, frame });

  const found = [10, 100].map((x) => frameOf({ place: { x, y: 10 }, look }));

  expect(found).toEqual([inner, frame]);
});

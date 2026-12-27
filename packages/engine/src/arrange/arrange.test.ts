import type { Id, Rect } from '@zukumi/model';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { moved } from '../geometry.ts';
import { align, distribute, type Alignment } from './align.ts';
import { followingPlace } from './follow.ts';
import { arrangeInGrid, gridShapes, shapeLike, shapeOfWidth, shapesWithin } from './grid.ts';
import { boundsOf, unitsOf, type Member, type Move, type Unit } from './units.ts';

const seed = 20_261_223;

function rect(x: number, y: number, width = 100, height = 100): Rect {
  return { x, y, width, height };
}

function member(id: Id, place: Rect, values: Partial<Member> = {}): Member {
  return { id, rect: place, parent: null, groups: [], ...values };
}

function units(...places: Rect[]): Unit[] {
  return unitsOf(places.map((place, index) => member(`unit-${String(index)}`, place)));
}

/** Rectangles of the units after the moves, in their first order. */
function after(before: readonly Unit[], moves: readonly Move[]): Rect[] {
  return before.map(({ id, rect: place }) => {
    const move = moves.find(({ ids }) => ids.includes(id));
    return move === undefined ? place : moved(place, move.by);
  });
}

const anyUnits = fc
  .array(
    fc.tuple(
      fc.integer({ min: -900, max: 900 }),
      fc.integer({ min: -900, max: 900 }),
      fc.integer({ min: 1, max: 300 }),
      fc.integer({ min: 1, max: 300 }),
    ),
    { minLength: 3, maxLength: 12 },
  )
  .map((places) => units(...places.map((place) => rect(...place))));

describe('units', () => {
  it('ZFL-08 AK1: with a group should count as one object', () => {
    const inGroup = { groups: ['outer', 'inner'] };
    const selected = [
      member('a', rect(0, 0), inGroup),
      member('b', rect(200, 50), { groups: ['outer'] }),
      member('c', rect(500, 0)),
    ];

    const found = unitsOf(selected);

    expect(found).toEqual([
      { id: 'outer', ids: ['a', 'b'], rect: rect(0, 0, 300, 150) },
      { id: 'c', ids: ['c'], rect: rect(500, 0) },
    ]);
  });

  it('ZFL-08 AK2: with an opened group should count the groups within it', () => {
    const selected = [
      member('a', rect(0, 0), { groups: ['outer', 'inner'] }),
      member('b', rect(200, 0), { groups: ['outer', 'inner'] }),
      member('c', rect(400, 0), { groups: ['outer'] }),
    ];

    expect(unitsOf(selected, 1).map(({ id }) => id)).toEqual(['inner', 'c']);
  });

  it('ZFL-08 AK1: with a frame and its content should count the frame only', () => {
    const selected = [
      member('frame', rect(0, 0, 500, 500)),
      member('content', rect(10, 10), { parent: 'frame' }),
    ];

    expect(unitsOf(selected)).toEqual([
      { id: 'frame', ids: ['frame'], rect: rect(0, 0, 500, 500) },
    ]);
  });
});

describe('align', () => {
  const small = rect(300, 200, 50, 40);
  const large = rect(0, 0, 200, 100);

  it.each<[Alignment, Rect, Rect]>([
    ['left', moved(small, { x: -300, y: 0 }), large],
    ['center', moved(small, { x: -150, y: 0 }), moved(large, { x: 75, y: 0 })],
    ['right', small, moved(large, { x: 150, y: 0 })],
    ['top', moved(small, { x: 0, y: -200 }), large],
    ['middle', moved(small, { x: 0, y: -100 }), moved(large, { x: 0, y: 70 })],
    ['bottom', small, moved(large, { x: 0, y: 140 })],
  ])('ZFL-08 AK1: with "%s" should line up within the selection', (to, ...expected) => {
    const selected = units(small, large);

    expect(after(selected, align(selected, to))).toEqual(expected);
  });

  it('ZFL-08 AK1: with units that are lined up already should move nothing', () => {
    expect(align(units(rect(0, 0), rect(0, 300)), 'left')).toEqual([]);
  });

  it('with a single unit should move nothing', () => {
    expect(align(units(small), 'left')).toEqual([]);
  });
});

describe('distribute', () => {
  it('ZFL-08 AK1: with different widths should leave equal gaps', () => {
    const selected = units(rect(0, 0, 100), rect(110, 0, 50), rect(400, 0, 200));

    const [, middle] = after(selected, distribute(selected, 'x'));

    expect(middle).toEqual(rect(225, 0, 50));
  });

  it('ZFL-08 AK1: with any units should keep the outer ones and make the gaps equal', () => {
    fc.assert(
      fc.property(anyUnits, (selected) => {
        const places = after(selected, distribute(selected, 'y')).sort(
          (a, b) => a.y + a.height / 2 - (b.y + b.height / 2),
        );
        const before = selected
          .map((unit) => unit.rect)
          .sort((a, b) => a.y + a.height / 2 - (b.y + b.height / 2));
        const gaps = places.slice(1).map(({ y }, index) => {
          const previous = places[index] ?? rect(0, NaN);
          return y - previous.y - previous.height;
        });
        expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.01);
        expect(places[0]?.y).toBeCloseTo(before[0]?.y ?? NaN, 2);
        expect(places.at(-1)?.y).toBeCloseTo(before.at(-1)?.y ?? NaN, 2);
      }),
      { seed },
    );
  });

  it('with two units should move nothing', () => {
    expect(distribute(units(rect(0, 0), rect(500, 0)), 'x')).toEqual([]);
  });
});

describe('grid', () => {
  it('ZFL-08 AK5: with five units should fill three columns in reading order', () => {
    const selected = units(rect(700, 10), rect(0, 0), rect(300, 20), rect(50, 400), rect(320, 390));

    const places = after(selected, arrangeInGrid(selected, { columns: 3, gap: 20 }));

    expect(places).toEqual([rect(240, 0), rect(0, 0), rect(120, 0), rect(0, 120), rect(120, 120)]);
  });

  it('ZFL-08 AK5: with different sizes should fit columns to the widest and rows to the highest', () => {
    const selected = units(rect(0, 0, 50, 50), rect(100, 0, 200, 80), rect(400, 0, 60, 120));

    const places = after(selected, arrangeInGrid(selected, { columns: 2, gap: 20 }));

    expect(places).toEqual([rect(0, 0, 50, 50), rect(80, 0, 200, 80), rect(0, 100, 60, 120)]);
  });

  it('ZFL-08 AK5: with any units should not let them overlap', () => {
    fc.assert(
      fc.property(anyUnits, fc.integer({ min: 1, max: 6 }), (selected, columns) => {
        const places = after(selected, arrangeInGrid(selected, { columns, gap: 20 }));
        const overlaps = places.flatMap((a, index) =>
          places
            .slice(index + 1)
            .filter(
              (b) =>
                a.x < b.x + b.width &&
                b.x < a.x + a.width &&
                a.y < b.y + b.height &&
                b.y < a.y + a.height,
            ),
        );
        expect(overlaps).toEqual([]);
      }),
      { seed },
    );
  });

  it('ZFL-08 AK7: with room in the frame only further left should move the corner there', () => {
    const selected = units(rect(150, 0), rect(150, 40), rect(150, 80));
    const frame = rect(0, 0, 350, 400);

    const places = after(selected, arrangeInGrid(selected, { columns: 3, gap: 20 }, frame));

    expect(places).toEqual([rect(10, 0), rect(130, 0), rect(250, 0)]);
  });

  it('ZFL-08 AK7: with any units in a frame should keep them in it if one of the shapes has room', () => {
    fc.assert(
      fc.property(anyUnits, (selected) => {
        const present = boundsOf(selected);
        const frame = { ...present, width: present.width + 200, height: present.height + 200 };
        const [shape] = shapesWithin(gridShapes(selected, 20), frame);
        fc.pre(shape !== undefined && shape.width <= frame.width && shape.height <= frame.height);

        const moves = arrangeInGrid(selected, { columns: shape.columns, gap: 20 }, frame);

        const bounds = boundsOf(
          after(selected, moves).map((place, id) => ({ id: String(id), rect: place })),
        );
        expect(bounds.x).toBeGreaterThanOrEqual(frame.x);
        expect(bounds.y).toBeGreaterThanOrEqual(frame.y);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(frame.x + frame.width);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(frame.y + frame.height);
      }),
      { seed },
    );
  });

  it('with nothing selected should move nothing', () => {
    expect(arrangeInGrid([], { columns: 1, gap: 20 })).toEqual([]);
  });
});

describe('number of columns', () => {
  const six = units(...Array.from({ length: 6 }, (_, index) => rect(index * 130, index * 3)));

  it('ZFL-08 AK7: with units of different sizes should know how large every grid is', () => {
    const selected = units(rect(0, 0, 50, 50), rect(100, 0, 200, 80), rect(400, 0, 60, 120));

    expect(gridShapes(selected, 20)).toEqual([
      { columns: 1, width: 200, height: 290 },
      { columns: 2, width: 280, height: 220 },
      { columns: 3, width: 350, height: 120 },
    ]);
  });

  it.each([
    ['a long row', rect(0, 0, 750, 115), 6],
    ['two rows', rect(0, 0, 400, 260), 3],
    ['a high column', rect(0, 0, 130, 800), 1],
  ])('ZFL-08 AK7: with %s should keep the shape', (_, present, columns) => {
    expect(shapeLike(gridShapes(six, 20), present).columns).toBe(columns);
  });

  it('ZFL-08 AK7: with a grid already should find the same number of columns', () => {
    const inGrid = units(rect(0, 0), rect(120, 0), rect(240, 0), rect(0, 120), rect(120, 120));

    expect(shapeLike(gridShapes(inGrid, 20), boundsOf(inGrid)).columns).toBe(3);
  });

  it.each([
    [-50, 1],
    [150, 1],
    [170, 2],
    [345, 3],
    [9_000, 6],
  ])('ZFL-08 AK7: with a width of %d should take the closest grid', (width, columns) => {
    expect(shapeOfWidth(gridShapes(six, 20), width).columns).toBe(columns);
  });

  it('ZFL-08 AK7: with a frame around should offer what has room in it', () => {
    const offered = shapesWithin(gridShapes(six, 20), rect(0, 0, 360, 400));

    expect(offered.map(({ columns }) => columns)).toEqual([2, 3]);
  });

  it('ZFL-08 AK7: with a frame too small for all should offer the one that needs the least', () => {
    const offered = shapesWithin(gridShapes(six, 20), rect(0, 0, 200, 200));

    expect(offered.map(({ columns }) => columns)).toEqual([2]);
  });
});

describe('following place', () => {
  const from = rect(0, 0, 180, 120);

  it.each([
    ['right', { x: 260, y: 0 }],
    ['left', { x: -260, y: 0 }],
    ['bottom', { x: 0, y: 200 }],
    ['top', { x: 0, y: -200 }],
  ] as const)('OBJ-04 AK9: with the side "%s" should keep a gap of 80', (side, place) => {
    expect(followingPlace(from, side, [])).toEqual(place);
  });

  it('OBJ-04 AK9: with taken places should skip them in the same direction', () => {
    const taken = [rect(300, 50), rect(600, 100)];

    expect(followingPlace(from, 'right', taken)).toEqual({ x: 780, y: 0 });
  });

  it.each([
    ['right', [rect(260, 0, 180, 120)], { x: 260, y: 200 }],
    ['left', [rect(-260, 0, 180, 120)], { x: -260, y: 200 }],
    ['bottom', [rect(0, 200, 180, 120)], { x: 260, y: 200 }],
    ['top', [rect(0, -200, 180, 120)], { x: 260, y: -200 }],
    ['right', [rect(260, 0, 180, 120), rect(260, 200, 180, 120)], { x: 260, y: -200 }],
    ['left', [rect(-260, 0, 180, 120), rect(-260, 200, 180, 120)], { x: -260, y: -200 }],
    ['bottom', [rect(0, 200, 180, 120), rect(260, 200, 180, 120)], { x: -260, y: 200 }],
    ['top', [rect(0, -200, 180, 120), rect(260, -200, 180, 120)], { x: -260, y: -200 }],
  ] as const)(
    'OBJ-04 AK9: with a branch already on the side "%s" should lie beside it',
    (side, branches, place) => {
      expect(followingPlace(from, side, branches, branches)).toEqual(place);
    },
  );

  it('OBJ-04 AK9: with something else before the branch should lie beside the branch', () => {
    const branch = rect(520, 0, 180, 120);

    const place = followingPlace(from, 'right', [rect(300, 50), branch], [branch]);

    expect(place).toEqual({ x: 520, y: 200 });
  });

  it('OBJ-04 AK9: with something else beside the branch should skip it', () => {
    const branch = rect(260, 0, 180, 120);

    const place = followingPlace(from, 'right', [branch, rect(300, 210)], [branch]);

    expect(place).toEqual({ x: 260, y: -200 });
  });

  it('OBJ-04 AK9: with an object that only touches the place should use it', () => {
    expect(followingPlace(from, 'right', [rect(439.999, 0)])).toEqual({ x: 260, y: 0 });
  });

  it('OBJ-04 AK9: with a fully taken direction should give up instead of searching on', () => {
    const place = followingPlace(from, 'right', [rect(0, 0, 1e9, 120)]);

    expect(place).toEqual({ x: 200 * 260, y: 0 });
  });
});

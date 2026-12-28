import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import type { Id, Rect } from './base.ts';
import type { DocumentView } from './client/index.ts';
import { outerRect } from './geometry/object-geometry.ts';
import { kinds } from './kinds/index.ts';
import {
  planRoom,
  roomDistance,
  roomOperations,
  type RoomInput,
  type RoomPlan,
} from './make-room.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import { applyTo } from './test-support/applying.ts';
import { noteObject, objectOf, shapeObject, testId } from './test-support/factories.ts';

vi.setConfig({ testTimeout: 60_000 });

const [first, second, third, holder, group] = [
  testId(1),
  testId(2),
  testId(3),
  testId(4),
  testId(5),
];

/** A shape of 100 by 100. */
function box(id: Id, x: number, y = 0, props: Record<string, unknown> = {}): BoardObject {
  return withProps(shapeObject(id, { x, y, width: 100, height: 100 }), props);
}

function frame(id: Id, x: number, width: number, props: Record<string, unknown> = {}): BoardObject {
  return withProps(objectOf('frame', id), { x, y: -50, width, height: 300, ...props });
}

/** Two lanes of 200 below each other. */
const twoLanes = withProps(objectOf('lanes', holder, { direction: 'rows', length: 600 }), {
  [`lanes/${testId(0x91)}`]: { rank: 'V00000', size: 200 },
  [`lanes/${testId(0x92)}`]: { rank: 'V00001', size: 200 },
});

function viewOf(objects: readonly BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

function planFor(
  objects: readonly BoardObject[],
  line: number,
  more: Partial<Pick<RoomInput, 'axis' | 'isFixed'>> = {},
): RoomPlan {
  const view = viewOf(objects);
  const rectOf = (object: BoardObject): Rect => outerRect(object, (id) => view.get(id));
  return planRoom({ objects: view, rectOf, axis: 'x', line, isFixed: () => false, ...more });
}

/** The board after everything beyond the line has moved, as the server would have it. */
function afterRoom(
  objects: readonly BoardObject[],
  line: number,
  distance: number,
  more: Parameters<typeof planFor>[2] = {},
): BoardObject[] {
  const operations = roomOperations(planFor(objects, line, more), distance, viewOf(objects));
  if (operations.length === 0) return [...objects];
  const applied = applyTo(objects, operations);
  if (!('state' in applied)) throw new Error('The server would refuse the change');
  return objects.map(({ id }) => applied.state.objects.get(id) ?? noteObject(id));
}

const xs = (objects: readonly BoardObject[]): number[] => objects.map(({ props }) => props.x);

it('ZFL-14: with a line between objects should move everything beyond it', () => {
  const objects = [box(first, 0), box(second, 200), box(third, 400)];

  expect(xs(afterRoom(objects, 150, 80))).toEqual([0, 280, 480]);
});

it('ZFL-14: with a line across should move what lies below', () => {
  const objects = [box(first, 0, 0), box(second, 0, 200)];

  const after = afterRoom(objects, 150, 80, { axis: 'y' });

  expect(after.map(({ props }) => props.y)).toEqual([0, 280]);
});

it('ZFL-14: with the line through objects should go by their middles', () => {
  const objects = [box(first, 90), box(second, 110, 200)];

  expect(xs(afterRoom(objects, 150, 80))).toEqual([90, 190]);
});

it('ZFL-14 AK1: with a frame beyond the line should take its content along', () => {
  const objects = [frame(holder, 200, 500), box(first, 300, 0, { parent: holder })];

  expect(xs(afterRoom(objects, 150, 80))).toEqual([280, 380]);
});

it('ZFL-14 AK1: with the line through a frame should let it grow and move a part of its content', () => {
  const objects = [
    frame(holder, 0, 500),
    box(first, 20, 0, { parent: holder }),
    box(second, 300, 0, { parent: holder }),
    box(third, 600),
  ];

  const after = afterRoom(objects, 200, 80);

  expect(xs(after)).toEqual([0, 20, 380, 680]);
  expect(after[0]?.props).toMatchObject({ width: 580 });
});

it('ZFL-14 AK1: with the line through nested frames should let both grow', () => {
  const inner = testId(6);
  const objects = [frame(holder, 0, 500), frame(inner, 50, 300, { parent: holder })];

  const after = afterRoom(objects, 200, 80);

  expect(after.map(({ props }) => props)).toMatchObject([
    { x: 0, width: 580 },
    { x: 50, width: 380 },
  ]);
});

it('ZFL-14 AK1: with the line through lanes should widen the one lane or lengthen all of them', () => {
  const [upper, lower] = [`lanes/${testId(0x91)}`, `lanes/${testId(0x92)}`];
  const objects = [twoLanes, box(first, 0, 250, { parent: holder })];

  const across = afterRoom(objects, 100, 80, { axis: 'y' });
  const along = afterRoom(objects, 300, 80);

  expect(across.map(({ props }) => props)).toMatchObject([
    { length: 600, [upper]: { size: 280 }, [lower]: { size: 200 } },
    { y: 330 },
  ]);
  expect(along[0]?.props).toMatchObject({ length: 680, [upper]: { size: 200 } });
});

it('ZFL-14 AK1: with connectors should move free ends beyond the line and leave the others attached', () => {
  const free = (x: number) => ({ object: null, anchor: null, x, y: 0 });
  const at = (object: Id) => ({ object, anchor: null, x: 0, y: 0 });
  const objects = [
    box(first, 200),
    withProps(objectOf('connector', second), { start: free(0), end: free(300) }),
    withProps(objectOf('connector', third), { start: at(first), end: free(20) }),
  ];

  const after = afterRoom(objects, 150, 80);

  expect(after[1]?.props).toMatchObject({ start: { x: 0 }, end: { x: 380 } });
  expect(after[2]?.props).toMatchObject({ start: { object: first }, end: { x: 20 } });
});

it('ZFL-14 AK1: with the line through a lower lane should widen that one alone', () => {
  const [upper, lower] = [`lanes/${testId(0x91)}`, `lanes/${testId(0x92)}`];

  const [after] = afterRoom([twoLanes], 300, 80, { axis: 'y' });

  expect(after?.props).toMatchObject({ [upper]: { size: 200 }, [lower]: { size: 280 } });
});

it('ZFL-14 AK2: with something locked in a later lane should not make the lanes end before it', () => {
  const locked = box(first, 0, 250, { parent: holder, locked: true });

  const plan = planFor([twoLanes, locked], 100, { axis: 'y' });

  expect(roomDistance(plan, -1_000)).toBe(-50);
});

it('ZFL-14 AK1: with a mind map beyond the line should take its topics along wherever they say they lie', () => {
  const objects = [
    objectOf('mindmap_node', first, { x: 400 }),
    objectOf('mindmap_node', second, { x: 0, branch: first }),
  ];

  expect([...planFor(objects, 150).moved]).toEqual([first, second]);
});

it('ZFL-14: with a group of nothing but connectors should move them together', () => {
  const at = (x: number) => ({ object: null, anchor: null, x, y: 0 });
  const connector = (id: Id, start: number, end: number): BoardObject =>
    withProps(objectOf('connector', id), { start: at(start), end: at(end), groups: [group] });
  const objects = [connector(first, 100, 300), connector(second, 300, 500)];

  const after = afterRoom(objects, 150, 80);

  expect(after.map(({ props }) => props)).toMatchObject([
    { start: { x: 180 }, end: { x: 380 } },
    { start: { x: 380 }, end: { x: 580 } },
  ]);
});

it('ZFL-14 AK3: with a locked connector should leave its free end and name it', () => {
  const end = { object: null, anchor: null, x: 300, y: 0 };
  const plan = planFor([withProps(objectOf('connector', first), { end, locked: true })], 150);

  expect([...plan.held]).toEqual([first]);
  expect(plan.ends.size).toBe(0);
});

it('ZFL-14: with objects somebody else deletes during the gesture should go on without them', () => {
  const end = { object: null, anchor: null, x: 300, y: 0 };
  const rest = box(third, 600);
  const gone = [
    frame(holder, 0, 500),
    box(first, 550),
    withProps(objectOf('connector', second), { end }),
  ];
  const plan = planFor([...gone, rest], 200);

  expect(roomOperations(plan, 80, viewOf([rest]))).toEqual([
    { op: 'set', object: third, props: { x: 680, y: 0 } },
  ]);
});

it('ZFL-14: with a group across the line should move it as a whole or not at all', () => {
  const inGroup = { groups: [group] };
  const objects = [box(first, 0, 0, inGroup), box(second, 300, 0, inGroup)];

  expect(xs(afterRoom(objects, 150, 80))).toEqual([80, 380]);
  expect(xs(afterRoom(objects, 250, 80))).toEqual([0, 300]);
});

it('ZFL-14 AK3: with locked and fixed objects should leave them and name them', () => {
  const objects = [box(first, 200, 0, { locked: true }), box(second, 400), box(third, 600)];
  const isFixed = ({ id }: BoardObject): boolean => id === second;

  const plan = planFor(objects, 150, { isFixed });

  expect([...plan.held]).toEqual([first, second]);
  expect([...plan.moved]).toEqual([third]);
});

it('ZFL-14 AK3: with a frame that holds something fixed should leave the frame as well', () => {
  const objects = [frame(holder, 200, 500), box(first, 300, 0, { parent: holder })];

  const plan = planFor(objects, 150, { isFixed: ({ id }) => id === first });

  expect([...plan.held]).toEqual([holder]);
  expect(plan.moved.size).toBe(0);
});

it('ZFL-14 AK3: with the line through a locked frame should leave it and everything in it', () => {
  const objects = [
    frame(holder, 0, 500, { locked: true }),
    box(first, 300, 0, { parent: holder }),
    box(second, 600),
  ];

  expect(xs(afterRoom(objects, 200, 80))).toEqual([0, 300, 680]);
});

it('ZFL-14 AK3: with hidden notes of others should never move them', () => {
  const props = { ...kinds.hidden_sheet.defaults(), locked: false, x: 300, y: 0, order: 'V00000' };
  const sheet: BoardObject = { ...noteObject(first), kind: 'hidden_sheet', props, texts: {} };

  expect([...planFor([sheet], 150).held]).toEqual([first]);
});

it('ZFL-14 AK2: with a gap closed should stop at the first contact', () => {
  const objects = [box(first, 0), box(second, 260), box(third, 200, 200)];

  expect(xs(afterRoom(objects, 150, -1_000))).toEqual([0, 100, 40]);
});

it('ZFL-14 AK2: with objects side by side should pass them when closing a gap', () => {
  const objects = [box(first, 0), box(second, 200, 500)];

  expect(xs(afterRoom(objects, 150, -190))).toEqual([0, 10]);
});

it('ZFL-14 AK2: with a frame should not make it smaller than what stays in it', () => {
  const objects = [frame(holder, 0, 500), box(first, 20, 0, { parent: holder }), box(second, 600)];

  const after = afterRoom(objects, 100, -1_000);

  expect(after[0]?.props).toMatchObject({ width: 120 });
  expect(xs(after)).toEqual([0, 20, 220]);
});

it('with nothing beyond the line should have nothing to do', () => {
  const plan = planFor([box(first, 0)], 500);

  expect([plan.least, plan.most]).toEqual([0, 0]);
  expect(roomOperations(plan, 80, viewOf([box(first, 0)]))).toEqual([]);
});

it('with a frame almost as wide as possible should only open as far as it can grow', () => {
  const plan = planFor([frame(holder, 0, 99_950)], 200);

  expect(roomDistance(plan, 80)).toBe(50);
});

interface Lying {
  readonly x: number;
  readonly y: number;
  readonly holds: boolean;
}

/** Shapes and frames with content, none of which overlap. */
const anyBoard = fc
  .uniqueArray(fc.record({ x: fc.nat(5), y: fc.nat(3), holds: fc.boolean() }), {
    selector: ({ x, y }: Lying) => `${String(x)} ${String(y)}`,
    maxLength: 16,
  })
  .chain((cells) =>
    fc.tuple(fc.constant(cells), fc.array(fc.nat(90), { minLength: 48, maxLength: 48 })),
  )
  .map(([cells, numbers]) =>
    cells.flatMap(({ x, y, holds }, index): BoardObject[] => {
      const [shift = 0, size = 0, inset = 0] = numbers.slice(index * 3, index * 3 + 3);
      const place = { x: x * 200 + shift, y: y * 200 + shift };
      const id = testId(100 + index);
      const width = 20 + size;
      if (!holds) return [withProps(box(id, 0), { ...place, width, height: width })];
      const content = { x: place.x + Math.floor(inset / 9), y: place.y + 5, width: 10, height: 10 };
      return [
        withProps(objectOf('frame', id), { ...place, width, height: 40 }),
        withProps(box(testId(200 + index), 0), { ...content, parent: id }),
      ];
    }),
  );

const rectsOf = (objects: readonly BoardObject[]): Rect[] => {
  const view = viewOf(objects);
  return objects.map((object) => outerRect(object, (id) => view.get(id)));
};

function overlaps(a: Rect, b: Rect): boolean {
  // Places are rounded to thousandths.
  const slack = 0.01;
  return (
    a.x + slack < b.x + b.width &&
    b.x + slack < a.x + a.width &&
    a.y + slack < b.y + b.height &&
    b.y + slack < a.y + a.height
  );
}

/** Pairs that overlap although neither holds the other. */
function collisions(objects: readonly BoardObject[]): string[] {
  const rects = rectsOf(objects);
  const area = (object: BoardObject): Id => object.props.parent ?? object.id;
  return objects.flatMap((a, index) =>
    objects.slice(index + 1).flatMap((b, offset) => {
      const [one, other] = [rects[index], rects[index + 1 + offset]];
      const isApart = one === undefined || other === undefined || !overlaps(one, other);
      return isApart || area(a) === area(b) ? [] : [`${a.id} ${b.id}`];
    }),
  );
}

const anyLine = fc.integer({ min: -50, max: 1_300 });
const anyAxis = fc.constantFrom<'x' | 'y'>('x', 'y');

it('ZFL-14 AK2: with a gap opened and closed again should have everything back in place', async () => {
  await fc.assert(
    fc.property(
      anyBoard,
      anyLine,
      anyAxis,
      fc.integer({ min: 1, max: 900 }),
      (objects, line, axis, distance) => {
        const opened = afterRoom(objects, line, distance, { axis });

        const closed = afterRoom(opened, line, -distance, { axis });

        expect(rectsOf(closed)).toEqual(rectsOf(objects));
      },
    ),
    { seed: 20_261_224, numRuns: 1_000 },
  );
});

it('ZFL-14 AK2: with any gap closed as far as possible should never let objects overlap', async () => {
  await fc.assert(
    fc.property(
      anyBoard,
      anyLine,
      anyAxis,
      fc.integer({ min: 1, max: 900 }),
      (objects, line, axis, distance) => {
        const before = collisions(objects);

        const closed = afterRoom(objects, line, -distance, { axis });

        expect(collisions(closed).filter((pair) => !before.includes(pair))).toEqual([]);
      },
    ),
    { seed: 20_261_224, numRuns: 1_000 },
  );
});

it('ZFL-14 AK1: with any room made or closed should keep content within its frame', async () => {
  await fc.assert(
    fc.property(
      anyBoard,
      anyLine,
      anyAxis,
      fc.integer({ min: -900, max: 900 }),
      (objects, line, axis, distance) => {
        const isInside = (all: readonly BoardObject[]): boolean[] => {
          const byId = new Map(all.map((object, index) => [object.id, rectsOf(all)[index]]));
          return all.map(({ id, props: { parent } }) => {
            const [own, outer] = [byId.get(id), parent === null ? undefined : byId.get(parent)];
            if (own === undefined || outer === undefined) return true;
            const slack = 0.01;
            return (
              own.x >= outer.x - slack &&
              own.y >= outer.y - slack &&
              own.x + own.width <= outer.x + outer.width + slack &&
              own.y + own.height <= outer.y + outer.height + slack
            );
          });
        };
        const before = isInside(objects);

        const after = isInside(afterRoom(objects, line, distance, { axis }));

        expect(after.filter((inside, index) => !inside && before[index] === true)).toEqual([]);
      },
    ),
    { seed: 20_261_224, numRuns: 1_000 },
  );
});

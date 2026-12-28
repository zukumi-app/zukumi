import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import type { Id } from './base.ts';
import type { DocumentView } from './client/index.ts';
import { holderAt, holdersOfUnchangeable, layerOrder, newHolders, withContent } from './layers.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import { noteObject, objectOf, testId } from './test-support/factories.ts';

const [outer, inner, note, other] = [testId(1), testId(2), testId(3), testId(4)];

function frame(
  id: Id,
  x: number,
  size: number,
  overrides: Record<string, unknown> = {},
): BoardObject {
  return withProps(objectOf('frame', id), { x, y: x, width: size, height: size, ...overrides });
}

function topic(id: Id, overrides: Record<string, unknown> = {}): BoardObject {
  return withProps(objectOf('mindmap_node', id), overrides);
}

function view(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

function changed(...objects: BoardObject[]): Map<Id, BoardObject> {
  return new Map(objects.map((object) => [object.id, object]));
}

function idsOf(objects: readonly BoardObject[]): Id[] {
  return objects.map(({ id }) => id);
}

it('OBJ-05: with content below its frame should draw it right above the frame', () => {
  const objects = [
    noteObject(note, { order: 'V00000', parent: outer }),
    noteObject(other, { order: 'V00003' }),
    frame(outer, 0, 900, { order: 'V00002' }),
  ];

  expect(idsOf(layerOrder(objects))).toEqual([outer, note, other]);
});

it('OBJ-05 AK3: with nested frames should draw each content right above its holder', () => {
  const objects = [
    frame(outer, 0, 900, { order: 'V00001' }),
    noteObject(other, { order: 'V00002', parent: outer }),
    frame(inner, 10, 300, { order: 'V00000', parent: outer }),
    noteObject(note, { order: 'V00009', parent: inner }),
  ];

  expect(idsOf(layerOrder(objects))).toEqual([outer, inner, note, other]);
});

it('NOT-10 AK1: with notes in a stack should draw the lowest rank on top, whatever their layer', () => {
  const objects = [
    noteObject(note, { order: 'V00005', parent: outer, rank: 'V00002' }),
    noteObject(other, { order: 'V00001', parent: outer, rank: 'V00001' }),
    noteObject(inner, { order: 'V00009', parent: outer }),
    objectOf('stack', outer, { order: 'V00000' }),
  ];

  expect(idsOf(layerOrder(objects))).toEqual([outer, inner, note, other]);
});

it('NOT-10: with a note in a stack that has just become a shape should still draw it above the stack', () => {
  const objects = [
    objectOf('shape', note, { order: 'V00001', parent: outer }),
    noteObject(other, { order: 'V00002', parent: outer, rank: 'V00001' }),
    objectOf('stack', outer, { order: 'V00003' }),
  ];

  expect(idsOf(layerOrder(objects))).toEqual([outer, note, other]);
});

it('OBJ-05: with a holder that is missing should still draw the object', () => {
  expect(idsOf(layerOrder([noteObject(note, { parent: outer })]))).toEqual([note]);
});

it('OBJ-05 AK3: with two frames in each other should still draw everything once', () => {
  const objects = [
    frame(outer, 0, 900, { parent: inner }),
    frame(inner, 0, 900, { parent: outer }),
    noteObject(note, { parent: inner }),
  ];

  expect(idsOf(layerOrder(objects)).sort()).toEqual([outer, inner, note].sort());
});

it('OBJ-05 AK1: with a frame should move everything in it, over any number of frames', () => {
  const objects = view(
    frame(outer, 0, 900),
    frame(inner, 0, 300, { parent: outer }),
    noteObject(note, { parent: inner }),
    noteObject(other),
  );

  expect([...withContent([outer], objects)].sort()).toEqual([outer, inner, note]);
});

it('ZFL-09 AK2: with something protected in an inner frame should also find the outer one', () => {
  const objects = view(
    frame(outer, 0, 900),
    frame(inner, 0, 300, { parent: outer }),
    noteObject(note, { parent: inner, protected: true }),
    noteObject(other, { protected: true }),
  );

  expect(holdersOfUnchangeable(objects, false)).toEqual(new Set([outer, inner]));
});

it('ZFL-09 AK2: with the right to protect should find nothing that holds something protected', () => {
  const objects = view(frame(outer, 0, 900), noteObject(note, { parent: outer, protected: true }));

  expect(holdersOfUnchangeable(objects, true)).toEqual(new Set());
});

it('ZFL-09 AK2: with a protected topic further out should find every topic on the way to it', () => {
  const objects = view(
    topic(outer),
    topic(inner, { branch: outer }),
    topic(note, { branch: inner, protected: true }),
    topic(other, { branch: outer }),
  );

  expect(holdersOfUnchangeable(objects, false)).toEqual(new Set([outer, inner]));
});

it('Q-02: with any frames and topics within each other should find what holds something unchangeable', async () => {
  const traits = fc.record({
    isTopic: fc.boolean(),
    // Only what comes before, so that nothing holds itself.
    holder: fc.option(fc.nat({ max: 11 })),
    isProtected: fc.boolean(),
    isVeiled: fc.boolean(),
  });
  await fc.assert(
    fc.property(
      fc.array(traits, { minLength: 12, maxLength: 12 }),
      fc.boolean(),
      (drawn, mayProtect) => {
        const all = drawn.map((each, index) => {
          const holder =
            each.holder !== null && each.holder < index ? drawn[each.holder] : undefined;
          // Only topics hang on topics.
          const isHeld = holder !== undefined && (each.isTopic || !holder.isTopic);
          return {
            ...each,
            id: testId(index + 1),
            holder: isHeld ? each.holder : null,
            hangsOnTopic: isHeld && holder.isTopic,
            // Only the contents of a frame can be hidden.
            isVeiled: each.isVeiled && !each.isTopic,
          };
        });
        const objects = view(
          ...all.map(({ id, isTopic, holder, hangsOnTopic, isProtected, isVeiled }) => {
            const holds = holder === null ? null : testId(holder + 1);
            const props = {
              [hangsOnTopic ? 'branch' : 'parent']: holds,
              protected: isProtected,
              ...(isVeiled && { isVeiled }),
            };
            return isTopic ? topic(id, props) : frame(id, 0, 100, props);
          }),
        );
        const goesAlongWith = (index: number): typeof all =>
          all.flatMap((each, at) => (each.holder === index ? [each, ...goesAlongWith(at)] : []));
        const expected = all.filter((_candidate, index) =>
          goesAlongWith(index).some((each) => each.isVeiled || (each.isProtected && !mayProtect)),
        );

        const found = holdersOfUnchangeable(objects, mayProtect);

        expect(found).toEqual(new Set(expected.map(({ id }) => id)));
      },
    ),
    { seed: 20_261_225 },
  );
});

it('OBJ-05 AK3: with a place in two nested frames should choose the inner one', () => {
  const frames = [frame(outer, 0, 900), frame(inner, 10, 300, { parent: outer })];

  const found = [frames, frames.toReversed()].map((objects) =>
    holderAt({ x: 20, y: 20, width: 50, height: 50 }, new Set(), view(...objects)),
  );

  expect(found).toEqual([inner, inner]);
});

it.each([
  ['the inner one of two in each other', { parent: outer, order: 'V00000' }, { order: 'V00001' }],
  ['the upper one of two that only lie there', { order: 'V00001' }, { order: 'V00000' }],
])('OBJ-05: with frames of the same size on one place should choose %s', (_name, chosen, below) => {
  const frames = [frame(inner, 0, 900, chosen), frame(outer, 0, 900, below)];

  const found = [frames, frames.toReversed()].map((objects) =>
    holderAt({ x: 20, y: 20, width: 50, height: 50 }, new Set(), view(...objects)),
  );

  expect(found).toEqual([inner, inner]);
});

it('WRK-13 AK4: with hidden contents should choose the frame around it instead', () => {
  const veiled = withProps(frame(inner, 10, 300, { parent: outer }), { isVeiled: true });
  const objects = view(frame(outer, 0, 900), veiled);

  expect(holderAt({ x: 20, y: 20, width: 50, height: 50 }, new Set(), objects)).toBe(outer);
});

it('WRK-13 AK4: with a frame around hidden contents should keep its place for everybody', () => {
  const veiled = withProps(frame(inner, 10, 300, { parent: outer }), { isVeiled: true });
  const objects = view(frame(outer, 0, 900), veiled);

  expect(holdersOfUnchangeable(objects, true)).toEqual(new Set([outer]));
});

it('OBJ-05 AK1: with a place that sticks out should choose no frame', () => {
  const objects = view(frame(outer, 0, 100));

  expect(holderAt({ x: 60, y: 20, width: 50, height: 50 }, new Set(), objects)).toBeNull();
});

it('OBJ-05 AK3: with a frame being moved should choose neither it nor a frame within it', () => {
  const objects = view(frame(outer, 0, 900), frame(inner, 0, 800, { parent: outer }));

  expect(holderAt({ x: 0, y: 0, width: 50, height: 50 }, new Set([outer]), objects)).toBeNull();
});

it('OBJ-05 AK1: with a note laid into a frame should belong to it', () => {
  const objects = view(frame(outer, 0, 900), noteObject(note, { x: 5_000 }));

  expect(newHolders(changed(noteObject(note, { x: 50, y: 50 })), objects)).toEqual(
    new Map([[note, outer]]),
  );
});

it('OBJ-05 AK1: with a frame that grows over a free note should take it in', () => {
  const objects = view(frame(outer, 0, 100), noteObject(note, { x: 50, y: 50 }));

  expect(newHolders(changed(frame(outer, 0, 900)), objects)).toEqual(new Map([[note, outer]]));
});

it('OBJ-05 AK1: with a frame that shrinks should let go what sticks out', () => {
  const objects = view(frame(outer, 0, 900), noteObject(note, { x: 50, y: 50, parent: outer }));

  expect(newHolders(changed(frame(outer, 0, 100)), objects)).toEqual(new Map([[note, null]]));
});

it('OBJ-05 AK1: with a frame moved together with its content should change no holder', () => {
  const objects = view(frame(outer, 0, 900), noteObject(note, { x: 50, y: 50, parent: outer }));
  const moved = changed(
    frame(outer, 5_000, 900),
    noteObject(note, { x: 5_050, y: 5_050, parent: outer }),
  );

  expect(newHolders(moved, objects).size).toBe(0);
});

it('OBJ-05 AK3: with two equal frames on the same place should not put them into each other', () => {
  const frames = [frame(outer, 0, 900), frame(inner, 0, 900)];

  const holders = newHolders(changed(...frames), view(...frames));

  expect(holders.size).toBe(1);
});

it('OBJ-10: with a kanban board that moves should keep its cards', () => {
  const board = objectOf('kanban', outer);
  const card = objectOf('card', note, { parent: outer });

  expect(newHolders(changed(withProps(board, { x: 700 })), view(board, card)).size).toBe(0);
});

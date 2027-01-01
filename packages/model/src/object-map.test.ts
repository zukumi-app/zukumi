import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { applyEntry, applyTransaction, type ServerContext } from './apply.ts';
import { limits } from './limits.ts';
import type { Id } from './base.ts';
import { withProps } from './object-changes.ts';
import { ObjectDraft } from './object-map.ts';
import type { BoardObject, BoardState } from './objects.ts';
import type { Operation } from './operations.ts';
import {
  alice,
  boardState,
  createNote,
  entry,
  epoch,
  noteObject,
  noteProps,
  objectOf,
  testId,
  transaction,
} from './test-support/factories.ts';
import { yjsTextMerger } from './text/index.ts';

const note = testId(1);
const other = testId(2);
const first = testId(0x101);

/** Counts every object somebody walks past, and every single look-up. */
class ObservedMap extends Map<Id, BoardObject> {
  visited = 0;
  lookedUp = 0;

  override get(id: Id): BoardObject | undefined {
    this.lookedUp += 1;
    return super.get(id);
  }

  override *entries(): MapIterator<[Id, BoardObject]> {
    for (const each of super.entries()) {
      this.visited += 1;
      yield each;
    }
  }

  override [Symbol.iterator](): MapIterator<[Id, BoardObject]> {
    return this.entries();
  }
}

function largeBoard(): { state: BoardState; objects: ObservedMap } {
  const objects = new ObservedMap();
  for (let number = 1; number <= 10_000; number += 1) {
    objects.set(testId(number), noteObject(testId(number)));
  }
  return { state: { epoch, seq: 10, objects }, objects };
}

function context(overrides: Partial<ServerContext> = {}): ServerContext {
  return {
    right: 'edit',
    actor: alice,
    text: yjsTextMerger,
    deleted: new Map(),
    chain: new Map(),
    rules: [],
    media: new Set(),
    accounts: new Set(),
    removedTexts: new Map(),
    objectLimit: limits.objectsPerBoard,
    ...overrides,
  };
}

function setX(object: Id, x: number): { op: 'set'; object: Id; props: { x: number } } {
  return { op: 'set', object, props: { x } };
}

function saved(state: BoardState, ...operations: Parameters<typeof transaction>[1][]): BoardState {
  const outcome = applyTransaction(state, transaction(first, ...operations), context());
  if (!('state' in outcome)) throw new Error('The transaction was rejected');
  return outcome.state;
}

it('Q-10: with a large board should not walk through it for a small transaction', () => {
  const { state, objects } = largeBoard();

  let next = state;
  for (let number = 1; number <= 50; number += 1) next = saved(next, setX(testId(number), number));

  expect(next.objects.get(testId(50))?.props.x).toBe(50);
  expect(objects.visited).toBe(0);
});

it('Q-10: with a large board should not walk through it for an entry', () => {
  const { state, objects } = largeBoard();

  let next = state;
  for (let number = 1; number <= 50; number += 1) {
    const change = { ...setX(testId(number), number), previous: 1 };
    next = applyEntry(next, entry(10 + number, first, change));
  }

  expect(next.objects.get(testId(50))?.props.x).toBe(50);
  expect(objects.visited).toBe(0);
});

it.each([
  ['the right is missing', { right: 'view' } as const, 1],
  ['there are too many operations', {}, 5_001],
])(
  'Q-10: with a transaction refused because %s should not even look at the board',
  (_, overrides, length) => {
    const { state, objects } = largeBoard();
    const operations = Array.from({ length }, () => setX(note, 1));

    const { result } = applyTransaction(
      state,
      transaction(first, ...operations),
      context(overrides),
    );

    expect(result.status).toBe('rejected');
    expect([objects.visited, objects.lookedUp]).toEqual([0, 0]);
  },
);

it('Q-10: with more changed objects than fit into the differences should walk rarely', () => {
  const { state, objects } = largeBoard();

  let next = state;
  for (let number = 1; number <= 200; number += 1) next = saved(next, setX(testId(number), number));

  expect(objects.visited).toBeLessThanOrEqual(10_000);
  expect([...next.objects.values()].filter(({ props }) => props.x > 0)).toHaveLength(200);
});

it('with a new version should leave the one before untouched', () => {
  const before = boardState([noteObject(note), noteObject(other)]);

  const after = saved(
    before,
    setX(note, 5),
    { op: 'delete', object: other },
    createNote(testId(3)),
  );

  expect([...before.objects.keys()]).toEqual([note, other]);
  expect(before.objects.get(note)?.props.x).toBe(0);
  expect([...after.objects.keys()]).toEqual([note, testId(3)]);
});

it('with two versions made from the same one should keep them apart', () => {
  const before = saved(boardState([noteObject(note)]), createNote(other));

  const [left, right] = [saved(before, setX(note, 1)), saved(before, setX(note, 2))];

  expect([left.objects.get(note)?.props.x, right.objects.get(note)?.props.x]).toEqual([1, 2]);
});

it('with every way to read a version should show the same objects', () => {
  const { objects } = saved(
    boardState([noteObject(note), noteObject(other)]),
    setX(note, 5),
    { op: 'delete', object: other },
    createNote(testId(3), { x: 7 }),
  );
  const visited: [Id, number][] = [];
  objects.forEach((object, id) => {
    visited.push([id, object.props.x]);
  });

  const expected = [
    [note, 5],
    [testId(3), 7],
  ];
  expect(visited).toEqual(expected);
  expect([...objects].map(([id, object]) => [id, object.props.x])).toEqual(expected);
  expect([...objects.entries()].map(([id]) => id)).toEqual([...objects.keys()]);
  expect([...objects.values()].map(({ id }) => id)).toEqual([...objects.keys()]);
  expect(objects.size).toBe(2);
  expect([note, other, testId(3)].map((id) => objects.has(id))).toEqual([true, false, true]);
  expect(objects.get(other)).toBeUndefined();
});

type Objects = ReadonlyMap<Id, BoardObject>;

/** Every way to read the objects, in an order that does not depend on their history. */
function readings(objects: Objects, ids: readonly Id[]): unknown {
  const visited: [Id, BoardObject][] = [];
  objects.forEach((object, id) => {
    visited.push([id, object]);
  });
  const sorted = <T>(all: Iterable<T>): string[] =>
    [...all].map((each) => JSON.stringify(each)).sort();
  return {
    size: objects.size,
    found: ids.map((id) => [objects.has(id), objects.get(id)]),
    keys: sorted(objects.keys()),
    values: sorted(objects.values()),
    entries: sorted(objects.entries()),
    spread: sorted(objects),
    visited: sorted(visited),
  };
}

const ids = Array.from({ length: 30 }, (_, index) => testId(index + 1));
const notes = ids.map((id) => noteObject(id));

/** Without checking the properties again, which would take most of the time. */
function noteAt(index: number, x: number): BoardObject {
  const [object = noteObject(testId(index + 1))] = notes.slice(index, index + 1);
  return withProps(object, { x });
}

const step = fc.record({
  /** Version to continue from, counted back from the latest. */
  back: fc.nat(3),
  /** Reading in between must not change anything. */
  isRead: fc.boolean(),
  changes: fc.array(fc.record({ index: fc.nat(ids.length - 1), x: fc.option(fc.nat(1_000)) }), {
    maxLength: 8,
  }),
});

it('with any changes should read like an ordinary map and leave all older versions as they were', async () => {
  await fc.assert(
    fc.property(
      fc.nat(ids.length),
      fc.array(step, { maxLength: 40, size: 'max' }),
      (size, steps) => {
        const start = new Map(notes.slice(0, size).map((object) => [object.id, object]));
        const versions: { objects: Objects; expected: Map<Id, BoardObject> }[] = [
          { objects: start, expected: new Map(start) },
        ];
        for (const { back, isRead, changes } of steps) {
          const from = versions[Math.max(0, versions.length - 1 - back)];
          if (from === undefined) throw new Error('unreachable');
          if (isRead) expect([...from.objects.keys()]).toHaveLength(from.expected.size);
          const draft = new ObjectDraft(from.objects);
          const expected = new Map(from.expected);
          for (const { index, x } of changes) {
            const id = testId(index + 1);
            if (x === null) {
              draft.delete(id);
              expected.delete(id);
            } else {
              const object = noteAt(index, x);
              draft.set(id, object);
              expected.set(id, object);
            }
            expect([draft.size, draft.has(id), draft.get(id)]).toEqual([
              expected.size,
              expected.has(id),
              expected.get(id),
            ]);
          }
          versions.push({ objects: draft.finish(), expected });
        }

        for (const { objects, expected } of versions) {
          expect(readings(objects, ids)).toEqual(readings(expected, ids));
        }
      },
    ),
    { seed: 20_261_223, numRuns: 100 },
  );
});

it('with a draft nobody finishes should leave the version as it was', () => {
  const { objects } = boardState([noteObject(note)]);
  const draft = new ObjectDraft(objects);

  draft.delete(note);

  expect([...objects.keys()]).toEqual([note]);
});

/** Notes from a pad with a limit, each deleted again, so that the limit is never reached. */
function takingAndGivingBack(pad: Id, times: number): Operation[] {
  return Array.from({ length: times }, (_, index) => testId(0x50_000 + index)).flatMap(
    (id): Operation[] => [
      { op: 'create', object: id, kind: 'note', props: noteProps({ pad }) },
      { op: 'delete', object: id },
    ],
  );
}

const [pad, known] = [testId(0x40_000), testId(0x40_001)];
const figureOf = (id: Id, person: Id): Operation => ({
  op: 'create',
  object: id,
  kind: 'person_figure',
  props: { x: 0, y: 0, order: 'V00000', person },
});

it.each<[string, Operation[]]>([
  [
    'figures of somebody who has left',
    Array.from({ length: 200 }, (_, index) => figureOf(testId(0x50_000 + index), alice)),
  ],
  ['notes from a pad with a limit', takingAndGivingBack(pad, 100)],
])(
  'B8: with many %s in one transaction should walk through a large board only a few times',
  (_, operations) => {
    const { state, objects } = largeBoard();
    objects.set(pad, objectOf('pad', pad, { limit: 1 }));
    objects.set(known, objectOf('person_figure', known, { person: alice }));

    const { result } = applyTransaction(
      state,
      transaction(first, ...operations),
      context({ accounts: new Set() }),
    );

    expect(result.status).toBe('accepted');
    // To count, to look for references to what is gone, and to look for layers that are too close.
    expect(objects.visited).toBeLessThanOrEqual(3 * objects.size);
  },
);

it('WRK-09: with a figure deleted, created and brought back in one transaction should keep all', () => {
  const [old, next, last] = [testId(31), testId(32), testId(33)];
  const state = boardState([objectOf('person_figure', old, { person: alice })]);

  const outcome = applyTransaction(
    state,
    transaction(
      first,
      figureOf(next, alice),
      { op: 'delete', object: old },
      figureOf(last, alice),
      { op: 'restore', object: old },
    ),
    context({ accounts: new Set([alice]) }),
  );

  if (!('state' in outcome)) throw new Error('The transaction was rejected');
  expect([...outcome.state.objects.keys()].toSorted()).toEqual([old, next, last]);
  expect(outcome.result.overruled).toEqual([]);
});

it('with objects changed at random should count the same as a walk through all of them', async () => {
  const kindOf = ({ kind }: BoardObject): string => kind;
  const change = fc.record({
    id: fc.integer({ min: 1, max: 6 }).map(testId),
    kind: fc.constantFrom('note', 'shape', null),
  });
  await fc.assert(
    fc.property(fc.array(change, { maxLength: 30 }), (changes) => {
      const draft = new ObjectDraft(boardState([noteObject(note), noteObject(other)]).objects);
      draft.count(kindOf, 'note');

      for (const { id, kind } of changes) {
        if (kind === null) draft.delete(id);
        else draft.set(id, objectOf(kind, id));
      }

      const all = [...draft.values()];
      for (const kind of ['note', 'shape'])
        expect(draft.count(kindOf, kind)).toBe(all.filter((object) => object.kind === kind).length);
    }),
    { seed: 20_261_225 },
  );
});

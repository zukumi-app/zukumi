import type { BoardObject, DocumentView, Id, Operation, Point } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../../board/test-support';
import {
  canStack,
  fanOut,
  inOrder,
  layOut,
  leafThrough,
  stackUp,
  type Stack,
} from './stack-operations';
import { stackedNotes } from './stacked-notes';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const [a, b, c, stackId] = [id(1), id(2), id(3), id(9)];

function viewOf(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (key) => byId.get(key), ids: () => byId.keys() };
}

/** The objects after the operations. */
function after(view: DocumentView, operations: readonly Operation[]): DocumentView {
  const objects = new Map([...view.ids()].map((key) => [key, view.get(key)]));
  for (const operation of operations) {
    const { object } = operation;
    if (operation.op === 'delete') objects.delete(object);
    if (operation.op === 'create') {
      objects.set(object, boardObject(operation.kind, operation.props, { id: object }));
    }
    const before = objects.get(object);
    if (operation.op === 'set' && before !== undefined) {
      const props = { ...before.props, ...operation.props };
      objects.set(object, { ...before, props } as BoardObject);
    }
  }
  return viewOf(...[...objects.values()].filter((object) => object !== undefined));
}

const note = (number: number, props: object = {}) =>
  boardObject('note', { order: `V0000${String(number)}`, ...props }, { id: id(number) });
const idsIn = (stack: Id, view: DocumentView) => stackedNotes(stack, view).map((each) => each.id);

/** A stack with three notes, the first on top. */
const stack = boardObject('stack', { x: 40, y: 60 }, { id: stackId });
const stacked = viewOf(
  stack,
  ...[a, b, c].map((_, index) =>
    note(index + 1, { parent: stackId, rank: `V0000${String(index)}` }),
  ),
);

it('NOT-10 AK1: with notes stacked should keep the highest one on top, at its place', () => {
  const view = viewOf(note(1), note(2), note(3, { x: 300, y: 80, scale: 1.4 }));
  const objects = [a, b, c].flatMap((each) => view.get(each) ?? []);

  const result = stackUp(objects, view, stackId);

  const done = after(view, result?.operations ?? []);
  expect(idsIn(stackId, done)).toEqual([c, b, a]);
  expect(done.get(stackId)?.props).toMatchObject({ x: 300, y: 80, scale: 1.4, fan: 'closed' });
});

it('NOT-10 AK1: with a note and a stack should put the note on top of that stack', () => {
  const added = note(4);
  const view = viewOf(...[...stacked.ids()].flatMap((each) => stacked.get(each) ?? []), added);

  const result = stackUp([stack, added], view, id(8));

  expect(result?.stack).toBe(stackId);
  expect(idsIn(stackId, after(view, result?.operations ?? []))).toEqual([id(4), a, b, c]);
});

it('NOT-10 AK1: with two stacks should make one of them', () => {
  const second = boardObject('stack', { order: 'V00009' }, { id: id(8) });
  const inside = note(4, { parent: id(8), rank: 'V00000' });
  const others = [...stacked.ids()].flatMap((each) => stacked.get(each) ?? []);
  const view = viewOf(...others, second, inside);

  const result = stackUp([stack, second], view, id(7));

  const done = after(view, result?.operations ?? []);
  expect(idsIn(id(8), done)).toEqual([a, b, c, id(4)]);
  expect(done.get(stackId)).toBeUndefined();
});

it('NOT-10 AK1: with anything but notes among the objects should not offer a stack', () => {
  expect(canStack([note(1), boardObject('shape')])).toBe(false);
  expect(canStack([note(1)])).toBe(false);
});

it.each([
  ['forward', 1, [b, c, a]],
  ['back', -1, [c, a, b]],
] as const)('NOT-10 AK2: with leafing %s should lose no note', (_, by, expected) => {
  const done = after(stacked, leafThrough(stackId, by, stacked));

  expect(idsIn(stackId, done)).toEqual(expected);
});

it('NOT-10 AK2: with a note without a place should still leaf through all of them', () => {
  const view = after(stacked, [{ op: 'set', object: c, props: { rank: null } }]);

  const done = after(view, leafThrough(stackId, 1, view));

  expect(idsIn(stackId, done)).toEqual([b, c, a]);
});

it('NOT-10 AK2: with a single note should have nothing to leaf through', () => {
  const view = viewOf(stack, note(1, { parent: stackId, rank: 'V00000' }));

  expect(leafThrough(stackId, 1, view)).toEqual([]);
});

it('NOT-10 AK2: with a new order should put the first note on top', () => {
  expect(idsIn(stackId, after(stacked, inOrder([c, a, b])))).toEqual([c, a, b]);
});

it('NOT-10 AK2: with an open stack should close it', () => {
  const open = { ...stack, props: { ...stack.props, fan: 'open' } } as unknown as Stack;

  expect(fanOut(open)).toMatchObject({ object: stackId, props: { fan: 'closed' } });
});

it('NOT-10 AK3: with the notes laid out should use the free places and dissolve the stack', () => {
  const places: Point[] = [0, 220, 440].map((x) => ({ x, y: 500 }));

  const { notes, operations } = layOut(stackId, stacked, () => places);

  const done = after(stacked, operations);
  expect(notes).toEqual([a, b, c]);
  expect(done.get(b)?.props).toMatchObject({ x: 220, y: 500, parent: null, rank: null });
  expect(done.get(stackId)).toBeUndefined();
});

it('NOT-10 AK3: with a frame around the free places should put the notes into it', () => {
  const frame = boardObject('frame', { x: -50, y: 450, width: 900, height: 400 }, { id: id(7) });
  const others = [...stacked.ids()].flatMap((each) => stacked.get(each) ?? []);
  const view = viewOf(frame, ...others);

  const { operations } = layOut(stackId, view, () => [{ x: 0, y: 500 }]);

  expect(operations[0]).toMatchObject({ object: a, props: { parent: id(7) } });
});

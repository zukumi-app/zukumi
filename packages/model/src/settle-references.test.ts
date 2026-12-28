import { expect, it } from 'vitest';
import { applyEntry } from './apply.ts';
import type { Id } from './base.ts';
import type { ConnectorEnd } from './kinds/connector.ts';
import { limits } from './limits.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import type { Operation, SentOperation } from './operations.ts';
import { acceptedBy, applyTo } from './test-support/applying.ts';
import {
  boardState,
  createOperationOf,
  noteObject,
  objectOf,
  testId,
} from './test-support/factories.ts';

const outer = testId(1);
const inner = testId(2);
const note = testId(3);
const line = testId(4);
const missing = testId(5);

function frame(id: Id, parent: Id | null = null): BoardObject {
  return objectOf('frame', id, { parent });
}

function to(object: Id | null, x = 0, y = 0): ConnectorEnd {
  return { object, anchor: null, x, y };
}

function connector(start: ConnectorEnd, end: ConnectorEnd): BoardObject {
  return objectOf('connector', line, { start, end });
}

function putInto(object: Id, parent: Id | null): Operation {
  return { op: 'set', object, props: { parent } };
}

function propsOf(objects: ReadonlyMap<Id, BoardObject>, id: Id): object | undefined {
  return objects.get(id)?.props;
}

it('OBJ-04 AK7: with a deleted object should leave its connector with a free end where it touched', () => {
  const objects = [noteObject(note), connector(to(note), to(null, 900, 100))];

  const { state } = acceptedBy(objects, [{ op: 'delete', object: note }]);

  expect(propsOf(state.objects, line)).toMatchObject({
    start: to(null, 200, 100),
    end: to(null, 900, 100),
  });
});

it('OBJ-04 AK7: with an object moved and deleted at once should use its last place', () => {
  const objects = [noteObject(note), connector(to(note), to(null, 900, 600))];

  const { state } = acceptedBy(objects, [
    { op: 'set', object: note, props: { y: 500 } },
    { op: 'delete', object: note },
  ]);

  expect(propsOf(state.objects, line)).toMatchObject({ start: to(null, 200, 600) });
});

it('OBJ-05: with a deleted frame should set its content free at the same place', () => {
  const objects = [frame(outer), noteObject(note, { x: 50, parent: outer })];

  const { state } = acceptedBy(objects, [{ op: 'delete', object: outer }]);

  expect(propsOf(state.objects, note)).toMatchObject({ parent: null, x: 50 });
});

it('ZUS-01 AK3: with detached references should tell everybody in the same entry', () => {
  const objects = [frame(outer), noteObject(note, { parent: outer })];

  const { state, entry } = acceptedBy(objects, [{ op: 'delete', object: outer }]);

  expect(applyEntry(boardState(objects), entry).objects.get(note)).toEqual(state.objects.get(note));
});

it('ZFL-13 AK2: with a reference detached by someone else should count as their work on the object', () => {
  const objects = [frame(outer), noteObject(note, { parent: outer }, { createdSeq: 7 })];

  const { result } = acceptedBy(objects, [{ op: 'delete', object: outer }]);

  expect(result.previous).toEqual({ [note]: 7 });
});

it('OBJ-05: with a frame deleted by someone else meanwhile should apply everything but the holder', () => {
  const operation: Operation = { op: 'set', object: note, props: { x: 70, parent: missing } };

  const { state, result } = acceptedBy([noteObject(note)], [operation]);

  expect(propsOf(state.objects, note)).toMatchObject({ x: 70, parent: null });
  expect(result.overruled).toEqual([]);
});

it.each([
  ['a note as holder', note],
  ['a connector as holder', line],
])('with %s should reject the transaction', (_case, holder) => {
  const objects = [noteObject(note), noteObject(inner), connector(to(null), to(null))];

  expect(applyTo(objects, [putInto(inner, holder)]).result).toMatchObject({
    reason: 'invalid',
    object: inner,
  });
});

it('with a connector to another connector should reject the transaction', () => {
  const objects = [objectOf('connector', note), connector(to(null), to(null))];
  const operation: Operation = { op: 'set', object: line, props: { end: to(note) } };

  expect(applyTo(objects, [operation]).result).toMatchObject({ reason: 'invalid', object: line });
});

it('OBJ-05 AK3: with a frame put into its own content should overrule only the holder', () => {
  const objects = [frame(outer), frame(inner, outer)];
  const operation: Operation = { op: 'set', object: outer, props: { x: 40, parent: inner } };

  const { state, result } = acceptedBy(objects, [operation]);

  expect(propsOf(state.objects, outer)).toMatchObject({ x: 40, parent: null });
  expect(result.overruled).toEqual([{ object: outer, props: ['parent'], cause: 'changed' }]);
});

it('OBJ-05 AK3: with a frame as its own holder should overrule it', () => {
  const { result } = acceptedBy([frame(outer)], [putInto(outer, outer)]);

  expect(result.overruled).toEqual([{ object: outer, props: ['parent'], cause: 'changed' }]);
});

it.each([
  ['outer first', [putInto(outer, inner), putInto(inner, null)]],
  ['inner first', [putInto(inner, null), putInto(outer, inner)]],
])('OBJ-05 AK3: with two frames swapped in one step, %s, should swap them', (_case, operations) => {
  const { state, result } = acceptedBy([frame(outer), frame(inner, outer)], operations);

  expect(result.overruled).toEqual([]);
  expect(propsOf(state.objects, outer)).toMatchObject({ parent: inner });
  expect(propsOf(state.objects, inner)).toMatchObject({ parent: null });
});

it('OBJ-05 AK3: with a forged circle of new frames should break it', () => {
  const create = (object: Id, parent: Id): SentOperation =>
    createOperationOf(object, 'frame', frame(object, parent).props);

  const { state } = acceptedBy([], [create(outer, inner), create(inner, outer)]);

  const parents = [outer, inner].map((id) => state.objects.get(id)?.props.parent);
  expect(parents.filter((parent) => parent === null)).toHaveLength(1);
});

it('OBJ-05 AK3: with more frames in each other than anybody needs should overrule the deepest', () => {
  const chain = Array.from({ length: limits.holderLevels + 2 }, (_, index) =>
    frame(testId(100 + index), index === 0 ? null : testId(99 + index)),
  );
  const last = chain.at(-1);
  if (last === undefined) throw new Error('The chain has an end');

  const { result } = acceptedBy([...chain, noteObject(note)], [putInto(note, last.id)]);

  expect(result.overruled).toEqual([{ object: note, props: ['parent'], cause: 'changed' }]);
});

it('ZFL-13 AK1: with content restored before its frame should put it back into the frame', () => {
  const deleted = new Map(
    [frame(outer), noteObject(note, { parent: outer })].map((each) => [each.id, each]),
  );

  const { state } = acceptedBy(
    [],
    [
      { op: 'restore', object: note },
      { op: 'restore', object: outer },
    ],
    { deleted },
  );

  expect(propsOf(state.objects, note)).toMatchObject({ parent: outer });
});

it('ZFL-13 AK1: with content restored without its frame should set it free', () => {
  const deleted = new Map([[note, noteObject(note, { parent: outer })]]);

  const { state } = acceptedBy([], [{ op: 'restore', object: note }], { deleted });

  expect(propsOf(state.objects, note)).toMatchObject({ parent: null });
});

it('OBJ-11 AK2: with a branch hung into its own branches should overrule it', () => {
  const objects = [
    objectOf('mindmap_node', outer),
    objectOf('mindmap_node', inner, { branch: outer }),
  ];

  const { result } = acceptedBy(objects, [{ op: 'set', object: outer, props: { branch: inner } }]);

  expect(result.overruled).toEqual([{ object: outer, props: ['branch'], cause: 'changed' }]);
});

it('OBJ-11 AK2: with a branch hung to anything but a topic should reject the transaction', () => {
  const objects = [objectOf('mindmap_node', outer), noteObject(note)];
  const operation: Operation = { op: 'set', object: outer, props: { branch: note } };

  expect(applyTo(objects, [operation]).result).toMatchObject({ reason: 'invalid' });
});

it('OBJ-09 AK1: with a card converted on a kanban board should leave the board', () => {
  const card = withProps(objectOf('card', note), { parent: outer });

  const { state } = acceptedBy(
    [objectOf('kanban', outer), card],
    [{ op: 'convert', object: note, kind: 'note' }],
  );

  expect(state.objects.get(note)).toMatchObject({ kind: 'note', props: { parent: null } });
});

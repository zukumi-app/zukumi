import { expect, it } from 'vitest';
import type { Id } from '../base.ts';
import type { ConnectorEnd } from '../kinds/connector.ts';
import { withProps } from '../object-changes.ts';
import type { BoardObject } from '../objects.ts';
import { objectIdOf, type Operation } from '../operations.ts';
import { emptyTextField } from '../rich-text.ts';
import { acceptedBy, applyTo } from '../test-support/applying.ts';
import { createNote, noteObject, objectOf, richText, testId } from '../test-support/factories.ts';
import { textUpdateFrom } from '../text/index.ts';
import type { ObjectEffect, TransactionRule } from './rule.ts';

const [note, other, frame, line] = [testId(1), testId(2), testId(3), testId(4)];

const noNewNotes: TransactionRule = ({ before, after }) =>
  before === undefined && after?.kind === 'note' ? 'locked_by_round' : null;

function protecting(id: Id): TransactionRule {
  return ({ object }) => (object === id ? 'protected' : null);
}

/** Everything the rules get to see of a transaction, and the objects its entry changes. */
function effectsOf(
  objects: readonly BoardObject[],
  operations: Operation[],
  deleted: ReadonlyMap<Id, BoardObject> = new Map(),
): { effects: ObjectEffect[]; changed: Set<Id> } {
  const effects: ObjectEffect[] = [];
  const watching: TransactionRule = (effect) => {
    effects.push(effect);
    return null;
  };
  const { entry } = acceptedBy(objects, operations, { rules: [watching], deleted });
  return { effects, changed: new Set(entry.operations.map(objectIdOf)) };
}

function set(object: Id, props: Record<string, unknown>): Operation {
  return { op: 'set', object, props };
}

function to(object: Id | null): ConnectorEnd {
  return { object, anchor: null, x: 0, y: 0 };
}

function typing(object: Id): Operation {
  const empty = emptyTextField(object);
  const update = textUpdateFrom(richText('Kasse'), empty);
  return { op: 'text', object, field: 'text', generation: object, update };
}

const framed = [objectOf('frame', frame), noteObject(note, { parent: frame })];
const connected = [
  noteObject(note),
  objectOf('connector', line, { start: to(note), end: to(null) }),
];

it('with a rule against one operation should reject the whole transaction', () => {
  const operations = [set(note, { x: 1 }), createNote(other)];

  expect(applyTo([noteObject(note)], operations, { rules: [noNewNotes] }).result).toMatchObject({
    status: 'rejected',
    reason: 'locked_by_round',
    object: other,
  });
});

it('with a transaction no rule objects to should save it', () => {
  const outcome = applyTo([noteObject(note)], [set(note, { x: 1 })], { rules: [noNewNotes] });

  expect(outcome.result).toMatchObject({ status: 'accepted' });
});

it('with an invalid operation should name the mistake and not the rule', () => {
  const outcome = applyTo([], [createNote(note, { scale: 99 })], { rules: [noNewNotes] });

  expect(outcome.result).toMatchObject({ status: 'rejected', reason: 'invalid' });
});

it.each<[string, BoardObject[], Operation[], Id[]]>([
  ['a new object', [], [createNote(note)], [note]],
  ['changed properties', [noteObject(note)], [set(note, { x: 1 })], [note]],
  ['a changed text', [noteObject(note)], [typing(note)], [note]],
  ['another kind', [noteObject(note)], [{ op: 'convert', object: note, kind: 'shape' }], [note]],
  ['a deleted object', [noteObject(note)], [{ op: 'delete', object: note }], [note]],
  ['an object taken out of its frame', framed, [set(note, { parent: null })], [note]],
  ['content whose frame is deleted', framed, [{ op: 'delete', object: frame }], [note, frame]],
  [
    'a connector whose object is deleted',
    connected,
    [{ op: 'delete', object: note }],
    [note, line],
  ],
  ['a connector given another end', connected, [set(line, { start: to(null) })], [line]],
])(
  'with %s should show the rules every object it changes',
  (_case, objects, operations, expected) => {
    const { effects, changed } = effectsOf(objects, operations);

    expect(effects.map(({ object }) => object).sort()).toEqual(expected);
    expect([...changed].sort()).toEqual(expected);
    expect(effects.some(({ isOnlyArranged }) => isOnlyArranged)).toBe(false);
  },
);

it('with a restored object should show the rules that it was not there before', () => {
  const deleted = new Map([[note, noteObject(note)]]);

  const { effects } = effectsOf([], [{ op: 'restore', object: note }], deleted);

  expect(effects).toMatchObject([{ object: note, before: undefined, after: { id: note } }]);
});

it('with a new object that needs room should show the rules its neighbour as only arranged', () => {
  const [below, between, above] = ['1', '2', '3'].map((digit) => `V00000${'0'.repeat(50)}${digit}`);
  const neighbours = [
    noteObject(note, { order: below ?? '' }),
    noteObject(line, { order: above ?? '' }),
  ];

  const { effects, changed } = effectsOf(neighbours, [createNote(other, { order: between ?? '' })]);

  expect(new Set(effects.map(({ object }) => object))).toEqual(changed);
  expect(effects.find(({ object }) => object === other)?.isOnlyArranged).toBe(false);
  expect(effects.some(({ isOnlyArranged }) => isOnlyArranged)).toBe(true);
});

it('with several operations on one object should show the rules the state before and after all', () => {
  const { effects } = effectsOf([noteObject(note)], [set(note, { x: 1 }), set(note, { x: 2 })]);

  expect(effects).toMatchObject([{ before: { props: { x: 0 } }, after: { props: { x: 2 } } }]);
});

it.each<[string, Operation[]]>([
  [
    'a change that comes too late',
    [{ op: 'set', object: note, props: { x: 1 }, ifUnchangedSince: { x: 0 } }],
  ],
  [
    'an object created and deleted again',
    [createNote(other, { order: 'V00001' }), { op: 'delete', object: other }],
  ],
])('with %s should show the rules nothing', (_case, operations) => {
  expect(effectsOf([noteObject(note)], operations).effects).toEqual([]);
});

it.each<[string, Operation]>([
  ['take it out of its frame', set(note, { parent: null })],
  ['delete the frame that holds it', { op: 'delete', object: frame }],
])('ZFL-09 AK2: with a protected note should not let anybody %s', (_case, operation) => {
  expect(applyTo(framed, [operation], { rules: [protecting(note)] }).result).toMatchObject({
    reason: 'protected',
    object: note,
  });
});

it('with a rule about a frame should let it see where an object lies now', () => {
  const closed: TransactionRule = ({ after, get }) => {
    const holder = after?.props.parent ?? null;
    return holder !== null && get(holder)?.props.locked === true ? 'protected' : null;
  };
  const objects = [withProps(objectOf('frame', frame), { locked: true }), noteObject(note)];

  const { result } = applyTo(objects, [set(note, { parent: frame })], { rules: [closed] });

  expect(result).toMatchObject({ reason: 'protected', object: note });
});

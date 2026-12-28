import { expect, it } from 'vitest';
import { applyTransaction, type AppliedTransaction, type ServerContext } from './apply.ts';
import type { Id } from './base.ts';
import { standaloneCopies } from './copies.ts';
import { isAllowedChange } from './known-names.ts';
import type { BoardObject } from './objects.ts';
import type { Operation, SentOperation } from './operations.ts';
import { countTaken } from './pads.ts';
import {
  alice,
  bob,
  boardState,
  createNote,
  createOperationOf,
  noteObject,
  objectOf,
  testId,
} from './test-support/factories.ts';
import { acceptedBy } from './test-support/applying.ts';
import { yjsTextMerger } from './text/index.ts';
import { limits } from './limits.ts';
import { exampleObject } from './example-object.ts';

const pad = testId(1);
const [first, second, third] = [testId(11), testId(12), testId(13)];

function padWith(props: { limit?: number | null; assignee?: Id | null } = {}): BoardObject {
  return {
    ...noteObject(pad),
    kind: 'pad',
    props: {
      ...{ x: 0, y: 0, order: 'V00000', parent: null, groups: [], locked: false, protected: false },
      ...{ format: 'normal', scale: 1, color: 'straw', limit: null, assignee: null },
      ...props,
    },
    texts: {},
  };
}

const taken = (id: Id, author: Id = alice): BoardObject => ({
  ...exampleObject('note', id, { pad, author }),
});

function apply(
  objects: readonly BoardObject[],
  operations: SentOperation[],
  overrides: Partial<ServerContext> = {},
): AppliedTransaction['result'] {
  return applyTransaction(
    boardState(objects),
    { id: testId(0x100), operations },
    {
      right: 'edit',
      actor: alice,
      text: yjsTextMerger,
      deleted: new Map(),
      chain: new Map(),
      media: new Set(),
      accounts: new Set([alice, bob]),
      removedTexts: new Map(),
      rules: [],
      objectLimit: limits.objectsPerBoard,
      ...overrides,
    },
  ).result;
}

const take = (id: Id) => createNote(id, { pad });

it('NOT-09 AK3: with a limit reached should refuse one more note', () => {
  const objects = [padWith({ limit: 2 }), taken(first), taken(second)];

  expect(apply(objects, [take(third)])).toMatchObject({
    status: 'rejected',
    reason: 'limit_reached',
    object: third,
  });
});

it('NOT-09 AK3: with several notes in one transaction should count them together', () => {
  const objects = [padWith({ limit: 2 }), taken(first)];

  expect(apply(objects, [take(second), take(third)])).toMatchObject({ reason: 'limit_reached' });
});

it('NOT-09 AK2: with somebody else having taken the most should still give one to the person', () => {
  const objects = [padWith({ limit: 1 }), taken(first, bob)];

  expect(apply(objects, [take(second)])).toMatchObject({ status: 'accepted' });
});

it('with no limit should give as many as anybody wants', () => {
  expect(apply([padWith(), taken(first)], [take(second)])).toMatchObject({ status: 'accepted' });
});

it('with a note deleted should allow another one', () => {
  const objects = [padWith({ limit: 1 }), taken(first)];

  const result = apply(objects, [{ op: 'delete', object: first }, take(second)]);

  expect(result).toMatchObject({ status: 'accepted' });
});

it('NOT-09 AK3: with notes taken, given back and taken again in one transaction should keep to the limit', () => {
  const objects = [padWith({ limit: 2 }), taken(first)];
  const again: Operation[] = [take(second), { op: 'delete', object: second }, take(third)];

  expect(apply(objects, again)).toMatchObject({ status: 'accepted' });
  expect(apply(objects, [...again, take(testId(14))])).toMatchObject({
    reason: 'limit_reached',
    object: testId(14),
  });
});

it('NOT-09 AK3: with a note made a shape in the same transaction should allow another one', () => {
  const objects = [padWith({ limit: 1 }), taken(first)];
  const convert: Operation = { op: 'convert', object: first, kind: 'shape' };

  expect(apply(objects, [take(second), convert])).toMatchObject({ reason: 'limit_reached' });
  expect(apply(objects, [convert, take(second)])).toMatchObject({ status: 'accepted' });
});

it('NOT-09 AK3: with a note brought back in the same transaction should count it again', () => {
  const objects = [padWith({ limit: 1 }), taken(first)];
  const back: Operation[] = [
    { op: 'delete', object: first },
    { op: 'restore', object: first },
  ];

  expect(apply(objects, [...back, take(second)])).toMatchObject({
    reason: 'limit_reached',
    object: second,
  });
});

it('with a deleted note restored beyond the limit should refuse it', () => {
  const objects = [padWith({ limit: 1 }), taken(second)];
  const deleted = new Map([[first, taken(first)]]);

  expect(apply(objects, [{ op: 'restore', object: first }], { deleted })).toMatchObject({
    reason: 'limit_reached',
  });
});

it('NOT-09 AK4: with the pad of somebody else should give nothing', () => {
  expect(apply([padWith({ assignee: bob })], [take(first)])).toMatchObject({
    reason: 'forbidden',
  });
});

it('NOT-09 AK4: with the own pad should give a note', () => {
  expect(apply([padWith({ assignee: alice })], [take(first)])).toMatchObject({
    status: 'accepted',
  });
});

it('with a pad for somebody without access should refuse the pad', () => {
  const { props } = padWith({ assignee: bob });
  const create = createOperationOf(pad, 'pad', props);

  expect(apply([], [create], { accounts: new Set([alice]) })).toMatchObject({ reason: 'invalid' });
});

it('with a pad that is gone should not count its notes any more', () => {
  expect(apply([taken(first)], [take(second)])).toMatchObject({ status: 'accepted' });
});

it('with a note on the board should not let anybody change the pad it comes from', () => {
  expect(isAllowedChange(taken(first), { pad: null })).toBe(false);
});

it('with a copy should not count it as taken from the pad', () => {
  const copies = standaloneCopies([taken(first)], () => undefined);

  expect(countTaken(copies, pad, alice)).toBe(0);
});

it('NOT-09 AK4, WRK-04 AK15: with no author stored should not store the pad either', () => {
  const { state, entry } = acceptedBy([padWith()], [take(first)], { isUnnamed: true });

  expect(state.objects.get(first)?.props).toMatchObject({ author: null, pad: null });
  expect(JSON.stringify(entry)).not.toContain(pad);
});

it('NOT-09 AK4: with no author stored should still refuse a note from a personal pad', () => {
  const objects = [padWith({ assignee: alice })];

  expect(apply(objects, [take(first)], { isUnnamed: true })).toMatchObject({
    status: 'rejected',
    reason: 'locked_by_round',
  });
});

it('WRK-04 AK15: with no author stored should keep everything else about other objects', () => {
  const { id, kind, props } = objectOf('text', first);
  const operation = createOperationOf(id, kind, props);

  const { state } = acceptedBy([], [operation], { isUnnamed: true });

  expect(state.objects.get(first)?.props).toEqual(props);
});

it('NOT-09 AK4: with an imported note should not let anybody else take from a personal pad', () => {
  const imported: Operation = { ...take(first), origin: 'import' };

  expect(apply([padWith({ assignee: bob })], [imported])).toMatchObject({
    status: 'rejected',
    reason: 'forbidden',
  });
});

it('with no author stored should not count the notes of anybody', () => {
  const objects = [padWith({ limit: 1 }), taken(first)];

  expect(apply(objects, [take(second)], { isUnnamed: true })).toMatchObject({ status: 'accepted' });
});

it('NOT-09 AK3: with an author stored should keep which pad the note comes from', () => {
  const { state } = acceptedBy([padWith()], [take(first)]);

  expect(state.objects.get(first)?.props).toMatchObject({ author: alice, pad });
});

it('NOT-09 AK3: with a note made a shape and another one taken should not turn the shape back', () => {
  const objects = [padWith({ limit: 1 }), taken(first)];
  const there: Operation = { op: 'convert', object: first, kind: 'shape' };
  const back: Operation = { op: 'convert', object: first, kind: 'note' };

  expect(apply(objects, [there, back])).toMatchObject({ status: 'accepted' });
  expect(apply(objects, [there, take(second), back])).toMatchObject({
    reason: 'limit_reached',
    object: first,
  });
});

it('NOT-09 AK3: with a round without names should not count the notes of the person when a shape turns back', () => {
  const objects = [padWith({ limit: 1 }), taken(first)];
  const there: Operation = { op: 'convert', object: first, kind: 'shape' };
  const back: Operation = { op: 'convert', object: first, kind: 'note' };

  const result = apply(objects, [there, take(second), back], { isUnnamed: true });

  expect(result).toMatchObject({ status: 'accepted' });
});

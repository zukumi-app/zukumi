import { expect, it } from 'vitest';
import { applyTransaction, type AppliedTransaction, type ServerContext } from './apply.ts';
import type { Id } from './base.ts';
import { isAllowedChange } from './known-names.ts';
import type { BoardObject } from './objects.ts';
import type { Operation, SentOperation } from './operations.ts';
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

it('NOT-09 AK3: with a limit stored earlier should give as many notes as anybody wants', () => {
  const objects = [padWith({ limit: 1 }), taken(first)];
  const there: Operation = { op: 'convert', object: first, kind: 'shape' };
  const back: Operation = { op: 'convert', object: first, kind: 'note' };

  expect(apply(objects, [there, take(second), take(third), back])).toMatchObject({
    status: 'accepted',
  });
});

it('NOT-09 AK4: with a note of somebody else restored should refuse it for a personal pad', () => {
  const deleted = new Map([[first, taken(first)]]);
  const restore: Operation = { op: 'restore', object: first };

  const result = apply([padWith({ assignee: bob })], [restore], { deleted });

  expect(result).toMatchObject({ status: 'rejected', reason: 'forbidden' });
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

it('with a pad that is gone should still allow the note', () => {
  expect(apply([], [take(first)])).toMatchObject({ status: 'accepted' });
});

it('with a note on the board should not let anybody change the pad it comes from', () => {
  expect(isAllowedChange(taken(first), { pad: null })).toBe(false);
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

it('NOT-09 AK3: with an author stored should keep which pad the note comes from', () => {
  const { state } = acceptedBy([padWith()], [take(first)]);

  expect(state.objects.get(first)?.props).toMatchObject({ author: alice, pad });
});

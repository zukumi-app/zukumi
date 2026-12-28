import { expect, it } from 'vitest';
import { applyEntry, applyTransaction, type ServerContext } from './apply.ts';
import { limits } from './limits.ts';
import type { BoardObject } from './objects.ts';
import type { CreateOperation, Operation, SentOperation } from './operations.ts';
import {
  accepted,
  apply,
  context,
  first,
  next,
  note,
  other,
  second,
} from './test-support/applying-to-note.ts';
import {
  bob,
  boardState,
  createNote,
  createOperationOf,
  noteObject,
  objectOf,
  testId,
  transaction,
} from './test-support/factories.ts';

it('NOT-02 AK2: with a height set directly should reject the transaction', () => {
  const outcome = apply([noteObject(note)], [{ op: 'set', object: note, props: { height: 90 } }]);

  expect(outcome).toEqual({
    result: { transaction: first, status: 'rejected', reason: 'invalid', object: note },
  });
});

it('ZUS-01 AK2: with changes to different properties should keep both', () => {
  const board = accepted(
    apply([noteObject(note)], [{ op: 'set', object: note, props: { color: 'mint' } }]),
  ).state;

  const outcome = applyTransaction(
    board,
    transaction(second, { op: 'set', object: note, props: { x: 5 } }),
    context(),
  );

  expect(accepted(outcome).state.objects.get(note)).toMatchObject({
    props: { color: 'mint', x: 5 },
    changedSeqs: { color: 11, x: 12 },
  });
});

it('ZUS-01 AK3: with two writes of one property should keep the later one', () => {
  const board = accepted(apply([noteObject(note)], [{ op: 'set', object: note, props: { x: 1 } }]));

  const outcome = applyTransaction(
    board.state,
    transaction(second, { op: 'set', object: note, props: { x: 2 } }),
    context(),
  );

  expect(accepted(outcome).state.objects.get(note)?.props.x).toBe(2);
});

it('ZUS-04 AK4: with a newer value should overrule only this property', () => {
  const object = noteObject(note, { x: 5 }, { changedSeqs: { x: 9 } });

  const outcome = accepted(
    apply(
      [object],
      [
        {
          op: 'set',
          object: note,
          props: { x: 1, color: 'mint' },
          ifUnchangedSince: { x: 8, color: 8 },
        },
      ],
    ),
  );

  expect(outcome.entry.operations).toEqual([
    { op: 'set', object: note, props: { color: 'mint' }, previous: 9 },
  ]);
  expect(outcome.result.overruled).toEqual([{ object: note, props: ['x'], cause: 'changed' }]);
});

it('with everything overruled should still save an entry without operations', () => {
  const outcome = accepted(apply([], [{ op: 'set', object: note, props: { x: 1 } }]));

  expect(outcome.entry).toEqual({ seq: next, transaction: first, operations: [] });
  expect(outcome.result.overruled).toEqual([{ object: note, props: ['x'], cause: 'deleted' }]);
});

it('with one deleted object among several should apply the rest', () => {
  const outcome = accepted(
    apply(
      [noteObject(other)],
      [
        { op: 'set', object: note, props: { x: 1 } },
        { op: 'set', object: other, props: { x: 1 } },
      ],
    ),
  );

  expect(outcome.state.objects.get(other)?.props.x).toBe(1);
});

it('with a created note should set the acting person as author', () => {
  const outcome = accepted(apply([], [createNote(note)]));

  expect(outcome.state.objects.get(note)).toMatchObject({
    props: { author: bob },
    createdSeq: next,
  });
});

it('with a change in the same transaction as the creation should not note a number for it', () => {
  const outcome = accepted(
    apply([], [createNote(note), { op: 'set', object: note, props: { x: 1 } }]),
  );

  expect(outcome.state.objects.get(note)?.changedSeqs).toEqual({});
});

it.each<[string, readonly BoardObject[], Operation[], Partial<ServerContext>]>([
  ['on the board', [noteObject(note)], [createNote(note)], {}],
  ['of a deleted object', [], [createNote(note)], { deleted: new Map([[note, noteObject(note)]]) }],
  [
    'deleted in the same transaction',
    [noteObject(note)],
    [{ op: 'delete', object: note }, createNote(note)],
    {},
  ],
])('with an id %s should reject the creation', (_case, objects, operations, overrides) => {
  expect(apply(objects, operations, overrides).result).toMatchObject({
    status: 'rejected',
    reason: 'id_taken',
    object: note,
  });
});

it('OBJ-06: with a stroke that is no Base64 should reject the creation', () => {
  const props = { ...objectOf('stroke', note).props, points: '!' };

  const { result } = apply([], [createOperationOf(note, 'stroke', props)]);

  expect(result).toMatchObject({ reason: 'invalid', object: note });
});

/** Whoever forges a message can name a kind that does not exist, which the types rule out. */
function withKind(operation: CreateOperation, kind: string): SentOperation {
  return { ...operation, kind };
}

it('with invalid properties should reject the creation', () => {
  const operation = withKind(createNote(note), 'poster');

  expect(apply([], [operation]).result).toMatchObject({ reason: 'invalid', object: note });
});

it('ZUS-05 AK1: with a rejected transaction should leave state and own writes untouched', () => {
  const chain = new Map<string, number>();
  const state = boardState([noteObject(note)]);

  const outcome = applyTransaction(
    state,
    transaction(
      first,
      { op: 'set', object: note, props: { x: 1 } },
      { op: 'set', object: note, props: { width: 1 } },
    ),
    context({ chain }),
  );

  expect(outcome.result.status).toBe('rejected');
  expect(state.objects.get(note)?.props.x).toBe(0);
  expect(chain.size).toBe(0);
});

it.each(['none', 'view', 'comment'] as const)(
  'with the right %s should reject every change',
  (right) => {
    expect(apply([], [createNote(note)], { right }).result).toMatchObject({ reason: 'forbidden' });
  },
);

it.each([
  [limits.operationsPerTransaction, 'accepted'],
  [limits.operationsPerTransaction + 1, 'rejected'],
])('with %d operations should answer that the transaction is %s', (length, status) => {
  const operations = Array.from({ length }, (): Operation => ({ op: 'delete', object: note }));

  expect(apply([], operations).result.status).toBe(status);
});

const fullBoard = Array.from(Array.from({ length: limits.objectsPerBoard }).keys(), (index) =>
  noteObject(testId(0x1000 + index)),
);

it('with one place left on the board should accept the last object', () => {
  expect(apply(fullBoard.slice(1), [createNote(note)]).result.status).toBe('accepted');
});

it('with a full board should reject another object', () => {
  expect(apply(fullBoard, [createNote(note)]).result).toMatchObject({ reason: 'limit_reached' });
});

it('VWC-06: with a lower limit for the board should reject the object beyond it', () => {
  const objects = [noteObject(note), noteObject(other)];

  expect(apply(objects, [createNote(testId(3))], { objectLimit: 2 }).result).toMatchObject({
    reason: 'limit_reached',
  });
});

it('VWC-06: with a limit below what the board already has should still let people delete', () => {
  const objects = [noteObject(note), noteObject(other), noteObject(testId(3))];

  const { result } = apply(objects, [{ op: 'delete', object: note }], { objectLimit: 1 });

  expect(result.status).toBe('accepted');
});

it('with more objects than allowed should still accept changes to them', () => {
  const objects = [...fullBoard, noteObject(note)];

  const { result } = apply(objects, [{ op: 'set', object: note, props: { x: 1 } }]);

  expect(result.status).toBe('accepted');
});

it('with an object put on the layer of another one should make room between them', () => {
  const objects = [noteObject(note, { order: 'V00000' }), noteObject(other, { order: 'V00001' })];

  const { state, entry } = accepted(
    apply(objects, [{ op: 'set', object: note, props: { order: 'V00001' } }]),
  );

  const orders = [...state.objects.values()].map(({ props }) => props.order);
  expect(new Set(orders).size).toBe(2);
  expect(applyEntry(boardState(objects), entry)).toEqual(state);
});

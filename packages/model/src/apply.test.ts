import { expect, it } from 'vitest';
import {
  acceptedResult,
  applyEntry,
  applyTransaction,
  extendChain,
  type AppliedTransaction,
  type ServerContext,
} from './apply.ts';
import { limits } from './limits.ts';
import { type BoardObject } from './objects.ts';
import { transactionSchema, type CreateOperation, type Operation } from './operations.ts';
import { emptyTextField } from './rich-text.ts';
import {
  alice,
  bob,
  boardState,
  createNote,
  entry,
  noteObject,
  objectOf,
  richText,
  shapeObject,
  testId,
  transaction,
} from './test-support/factories.ts';
import { textUpdateFrom, yjsTextMerger } from './text/index.ts';

const note = testId(1);
const other = testId(2);
const deletion: Operation = { op: 'delete', object: note };
const first = testId(0x101);
const second = testId(0x102);
/** The board state of the factories ends with the number 10. */
const next = 11;

function context(overrides: Partial<ServerContext> = {}): ServerContext {
  return {
    right: 'edit',
    actor: bob,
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

function apply(
  objects: readonly BoardObject[],
  operations: Operation[],
  overrides: Partial<ServerContext> = {},
): AppliedTransaction {
  return applyTransaction(
    boardState(objects),
    transaction(first, ...operations),
    context(overrides),
  );
}

function accepted(outcome: AppliedTransaction): Extract<AppliedTransaction, { entry: unknown }> {
  if (!('entry' in outcome)) throw new Error(`Rejected: ${outcome.result.reason}`);
  return outcome;
}

function typed(text: string, field = emptyTextField(note)): Operation {
  return {
    op: 'text',
    object: note,
    field: 'text',
    generation: field.generation,
    update: textUpdateFrom(richText(text), field),
  };
}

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
])('with an id %s should reject the creation', (_, objects, operations, overrides) => {
  expect(apply(objects, operations, overrides).result).toMatchObject({
    status: 'rejected',
    reason: 'id_taken',
    object: note,
  });
});

it('OBJ-06: with a stroke that is no Base64 should reject the creation', () => {
  const props = { ...objectOf('stroke', note).props, points: '!' };

  const { result } = apply(
    [],
    [{ op: 'create', object: note, kind: 'stroke', props } as Operation],
  );

  expect(result).toMatchObject({ reason: 'invalid', object: note });
});

it('with invalid properties should reject the creation', () => {
  const operation = { ...createNote(note), kind: 'poster' } as unknown as CreateOperation;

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

const fullBoard = Array.from({ length: limits.objectsPerBoard }, (_, index) =>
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

it('with a deleted object should return its last version', () => {
  const outcome = accepted(
    apply(
      [noteObject(note)],
      [
        { op: 'set', object: note, props: { x: 7 } },
        { op: 'delete', object: note },
      ],
    ),
  );

  expect(outcome.state.objects.has(note)).toBe(false);
  expect(outcome.deleted).toMatchObject([{ id: note, props: { x: 7 } }]);
});

it('with a text changed right before the deletion should return the object with this text', () => {
  const outcome = accepted(
    apply([noteObject(note)], [typed('last words'), { op: 'delete', object: note }]),
  );

  expect(outcome.deleted[0]?.texts.text?.content).toEqual(richText('last words'));
  expect(outcome.entry.operations).toMatchObject([
    { op: 'text', content: richText('last words') },
    { op: 'delete' },
  ]);
});

it('with an object created and deleted at once should return it as deleted', () => {
  const outcome = accepted(apply([], [createNote(note), { op: 'delete', object: note }]));

  expect(outcome.deleted.map(({ id }) => id)).toEqual([note]);
});

it('with a deletion that comes twice should overrule the second one', () => {
  expect(accepted(apply([], [{ op: 'delete', object: note }])).result.overruled).toEqual([
    { object: note, cause: 'deleted' },
  ]);
});

it.each([
  ['a property', { x: 9 }],
  ['the text', { 'text:text': 9 }],
])('with a later change of %s should overrule a conditional deletion', (_, changedSeqs) => {
  const object = noteObject(note, {}, { changedSeqs });

  const outcome = accepted(apply([object], [{ op: 'delete', object: note, ifUnchangedSince: 8 }]));

  expect(outcome.state.objects.has(note)).toBe(true);
  expect(outcome.result.overruled).toEqual([{ object: note, cause: 'changed' }]);
});

it('OBJ-02 AK2: with text from someone else should overrule a deletion meant for a blank object', () => {
  const written = accepted(apply([noteObject(note)], [typed('theirs')])).state.objects.get(note);

  const outcome = accepted(
    apply([written ?? noteObject(note)], [{ op: 'delete', object: note, onlyIfBlank: true }]),
  );

  expect(outcome.state.objects.get(note)?.texts.text?.content).toEqual(richText('theirs'));
  expect(outcome.entry.operations).toEqual([]);
  expect(outcome.result.overruled).toEqual([{ object: note, cause: 'changed' }]);
});

it('OBJ-02 AK2: with text in the same transaction should overrule a deletion meant for a blank object', () => {
  const outcome = accepted(
    apply(
      [noteObject(note)],
      [typed('last words'), { op: 'delete', object: note, onlyIfBlank: true }],
    ),
  );

  expect(outcome.state.objects.get(note)?.texts.text?.content).toEqual(richText('last words'));
});

it('with a text that is too long should reject the transaction even if the object is deleted next', () => {
  const operations = [typed('x'.repeat(limits.textCharacters + 1)), deletion];

  expect(apply([noteObject(note)], operations).result).toEqual({
    ...{ transaction: first, status: 'rejected' },
    ...{ reason: 'limit_reached', object: note, field: 'text' },
  });
});

it('OBJ-02 AK2: with nothing but spaces should apply a deletion meant for a blank object', () => {
  const outcome = accepted(
    apply([noteObject(note)], [typed(' '), { op: 'delete', object: note, onlyIfBlank: true }]),
  );

  expect(outcome.state.objects.has(note)).toBe(false);
});

it('with nothing changed since should apply a conditional deletion', () => {
  const object = noteObject(note, {}, { changedSeqs: { x: 8 } });

  const outcome = accepted(apply([object], [{ op: 'delete', object: note, ifUnchangedSince: 8 }]));

  expect(outcome.state.objects.has(note)).toBe(false);
});

it('ZFL-13 AK2: with a restored object should not take the value of someone else for an own one', () => {
  const object = noteObject(note, { x: 7 }, { changedSeqs: { x: 9 } });
  const chain = new Map<string, number>();
  const shared = context({ chain, deleted: new Map([[note, object]]) });
  const restored = accepted(
    applyTransaction(boardState(), transaction(first, { op: 'restore', object: note }), shared),
  );

  const outcome = applyTransaction(
    restored.state,
    transaction(second, { op: 'set', object: note, props: { x: 1 }, ifUnchangedSince: { x: 8 } }),
    shared,
  );

  expect(accepted(outcome).result.overruled).toEqual([
    { object: note, props: ['x'], cause: 'changed' },
  ]);
});

it('with a deleted object should restore it completely and keep the numbers of its properties', () => {
  const object = noteObject(note, { x: 7 }, { changedSeqs: { x: 9 } });

  const outcome = accepted(
    apply([], [{ op: 'restore', object: note }], { deleted: new Map([[note, object]]) }),
  );

  const restored = { ...object, changedSeqs: { x: 9, restored: next } };
  expect(outcome.state.objects.get(note)).toEqual(restored);
  expect(outcome.entry.operations).toEqual([{ op: 'create', object: restored }]);
});

it('with deletion and restoration in one transaction should not report it as deleted', () => {
  const outcome = accepted(
    apply(
      [noteObject(note)],
      [
        { op: 'delete', object: note },
        { op: 'restore', object: note },
      ],
    ),
  );

  expect(outcome.state.objects.has(note)).toBe(true);
  expect(outcome.deleted).toEqual([]);
});

it.each<[string, readonly BoardObject[], 'changed' | 'deleted']>([
  ['that is on the board', [noteObject(note)], 'changed'],
  ['that nobody knows any more', [], 'deleted'],
])('with an object %s should overrule its restoration', (_, objects, cause) => {
  expect(accepted(apply(objects, [{ op: 'restore', object: note }])).result.overruled).toEqual([
    { object: note, cause },
  ]);
});

it.each<[string, BoardObject, Operation]>([
  [
    'an object that is of this kind already',
    shapeObject(note),
    { op: 'convert', object: note, kind: 'shape' },
  ],
  [
    'an object somebody has converted since',
    noteObject(note, {}, { changedSeqs: { kind: 9 } }),
    { op: 'convert', object: note, kind: 'shape', ifUnchangedSince: 8 },
  ],
])('with %s should overrule the conversion', (_, object, conversion) => {
  const outcome = accepted(apply([object], [conversion]));

  expect(outcome.state.objects.get(note)).toEqual(object);
  expect(outcome.entry.operations).toEqual([]);
  expect(outcome.result.overruled).toEqual([{ object: note, props: ['kind'], cause: 'changed' }]);
});

it('with an object of a kind nothing can be converted from should reject the transaction', () => {
  const conversion: Operation = { op: 'convert', object: note, kind: 'note' };

  expect(apply([objectOf('table', note)], [conversion]).result).toMatchObject({
    ...{ reason: 'invalid', object: note },
  });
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

it('with a text update should save the update together with the new text', () => {
  const operation = typed('Kasse schließen');

  const outcome = accepted(apply([noteObject(note)], [operation]));

  expect(outcome.entry.operations).toEqual([
    { ...operation, content: richText('Kasse schließen'), previous: 1 },
  ]);
  expect(outcome.state.objects.get(note)).toMatchObject({
    texts: { text: { content: richText('Kasse schließen') } },
    changedSeqs: { 'text:text': next },
  });
});

it('with a deleted object should overrule the text', () => {
  expect(accepted(apply([], [typed('late')])).result.overruled).toEqual([
    { object: note, field: 'text', cause: 'deleted' },
  ]);
});

it('with a replaced text should overrule an update of the old one', () => {
  const object = noteObject(note);
  const replaced = { ...object, texts: { text: emptyTextField(other) } };

  expect(accepted(apply([replaced], [typed('late')])).result.overruled).toEqual([
    { object: note, field: 'text', cause: 'text_replaced' },
  ]);
});

const foreignNames = ['caption', 'constructor', '__proto__', 'a\0b', '\ud800', 'x'.repeat(100_000)];

it.each(
  foreignNames.flatMap((name) => [
    { name, board: 'an object', objects: [noteObject(note)] },
    { name, board: 'a deleted object', objects: [] },
  ]),
)(
  'with an unknown text field of $board should reject it without repeating the name',
  ({ name, objects }) => {
    const operation: Operation = {
      op: 'text',
      object: note,
      field: name,
      generation: note,
      update: '',
    };

    expect(apply(objects, [operation]).result).toEqual({
      transaction: first,
      status: 'rejected',
      reason: 'invalid',
      object: note,
    });
  },
);

it.each(
  foreignNames.flatMap((name) => [
    { name, board: 'an object', objects: [noteObject(note)] },
    { name, board: 'a deleted object', objects: [] },
  ]),
)(
  'with an unknown property of $board should reject it without repeating the name',
  ({ name, objects }) => {
    const props = Object.fromEntries([[name, 1]]);

    expect(apply(objects, [{ op: 'set', object: note, props }]).result).toEqual({
      transaction: first,
      status: 'rejected',
      reason: 'invalid',
      object: note,
    });
  },
);

it.each([
  ['set', '{"op":"set","object":"ID","props":{"x":1,"__proto__":{"y":7}}}'],
  ['condition', '{"op":"set","object":"ID","props":{"x":1},"ifUnchangedSince":{"__proto__":1}}'],
  [
    'create',
    '{"op":"create","object":"ID","kind":"note","props":{"x":0,"y":0,"order":"V00000","format":"normal","scale":1,"color":"straw","__proto__":{"author":"x"}}}',
  ],
])('with the key __proto__ in a received %s should reject the transaction', (_, json) => {
  const operation: unknown = JSON.parse(json.replace('ID', testId(5)));
  const { operations } = transactionSchema.parse({ id: first, operations: [operation] });

  expect(apply([], operations).result).toMatchObject({ status: 'rejected', reason: 'invalid' });
});

it('with a condition for a property it does not write should reject the transaction', () => {
  const operation: Operation = {
    op: 'set',
    object: note,
    props: { x: 1 },
    ifUnchangedSince: { y: 10 },
  };

  expect(apply([noteObject(note)], [operation]).result).toMatchObject({ reason: 'invalid' });
});

it('with the author of a deleted object should reject the change', () => {
  const operation: Operation = { op: 'set', object: note, props: { author: alice } };

  expect(apply([], [operation]).result).toMatchObject({ reason: 'invalid', object: note });
});

it('with a text field objects of the kind do not have should reject the transaction', () => {
  const operation = { ...typed('text'), field: 'description' } as Operation;

  expect(apply([noteObject(note)], [operation]).result).toMatchObject({
    reason: 'invalid',
    object: note,
    field: 'description',
  });
});

it('ZUS-05 AK1: with a damaged text update should reject the transaction', () => {
  const operation: Operation = {
    op: 'text',
    object: note,
    field: 'text',
    generation: note,
    update: '####',
  };

  expect(apply([noteObject(note)], [operation]).result).toMatchObject({
    reason: 'invalid',
    object: note,
    field: 'text',
  });
});

it('ZUS-04 AK3: with two own writes on the same base should apply both', () => {
  const chain = new Map<string, number>();
  const write = (id: string, x: number) =>
    transaction(id, { op: 'set', object: note, props: { x }, ifUnchangedSince: { x: 10 } });
  const board = accepted(
    applyTransaction(boardState([noteObject(note)]), write(first, 1), context({ chain })),
  );

  const outcome = accepted(applyTransaction(board.state, write(second, 2), context({ chain })));

  expect(outcome.state.objects.get(note)?.props.x).toBe(2);
  expect(outcome.result.overruled).toEqual([]);
});

it('ZUS-04 AK3: with a repeated creation in the message should not overrule the next write', () => {
  const chain = new Map<string, number>();
  const saved = accepted(apply([], [createNote(note)]));
  extendChain(chain, saved.entry);

  const outcome = applyTransaction(
    saved.state,
    transaction(second, {
      op: 'set',
      object: note,
      props: { x: 2 },
      ifUnchangedSince: { x: 10 },
    }),
    context({ chain }),
  );

  expect(accepted(outcome).result.overruled).toEqual([]);
});

it('with several changes of an object should name the last change before the transaction', () => {
  const outcome = accepted(
    apply(
      [noteObject(note, {}, { changedSeqs: { x: 7, restored: 9 } }), noteObject(other)],
      [
        { op: 'set', object: note, props: { y: 1 } },
        typed('text'),
        { op: 'set', object: other, props: { x: 1 } },
        createNote(testId(3)),
        { op: 'set', object: testId(3), props: { x: 1 } },
      ],
    ),
  );

  expect(outcome.result.previous).toEqual({ [note]: 7, [other]: 1 });
});

it('ZUS-05 AK1: with a repeated transaction should build the same answer from what was saved', () => {
  const { entry: saved, result } = accepted(
    apply(
      [noteObject(note, {}, { changedSeqs: { x: 9 } })],
      [{ op: 'set', object: note, props: { x: 1, y: 1 }, ifUnchangedSince: { x: 8, y: 8 } }],
    ),
  );

  expect(acceptedResult(saved, result.overruled)).toEqual(result);
});

it('ZUS-04 AK4: with foreign work under an own change of the message should keep the object', () => {
  const chain = new Map<string, number>();
  const shared = context({ chain });
  const board = applyTransaction(
    boardState([noteObject(note, {}, { changedSeqs: { 'text:text': 9 } })]),
    transaction(first, typed('own')),
    shared,
  );

  const outcome = applyTransaction(
    accepted(board).state,
    transaction(second, { op: 'delete', object: note, ifUnchangedSince: 8 }),
    shared,
  );

  expect(accepted(outcome).result.overruled).toEqual([{ object: note, cause: 'changed' }]);
});

it('ZUS-04 AK4: with foreign work under a change of the same transaction should keep the object', () => {
  const object = noteObject(note, {}, { changedSeqs: { 'text:text': 9 } });

  const outcome = apply(
    [object],
    [typed('own'), { op: 'delete', object: note, ifUnchangedSince: 8 }],
  );

  expect(accepted(outcome).state.objects.has(note)).toBe(true);
});

it('with an older repeated entry should keep the higher number in the chain', () => {
  const chain = new Map([[`${note}/x`, 20]]);

  extendChain(chain, entry(11, first, { op: 'set', object: note, props: { x: 1 }, previous: 10 }));

  expect(chain.get(`${note}/x`)).toBe(20);
});

it('with the saved entry should lead another instance to the same objects', () => {
  const state = boardState([noteObject(note), noteObject(other)]);
  const outcome = accepted(
    applyTransaction(
      state,
      transaction(
        first,
        { op: 'set', object: note, props: { x: 3 } },
        typed('text'),
        { op: 'delete', object: other },
        createNote(testId(3)),
      ),
      context({ actor: alice }),
    ),
  );

  const copy = applyEntry(state, outcome.entry);

  expect(copy.seq).toBe(next);
  expect([...copy.objects.keys()]).toEqual([...outcome.state.objects.keys()]);
  expect(copy.objects.get(note)).toMatchObject({
    props: { x: 3 },
    texts: { text: { content: richText('text') } },
    changedSeqs: { x: next, 'text:text': next },
  });
});

it('with text entries should collect the updates in their order', () => {
  const update = (seq: number, id: string) =>
    entry(seq, id, {
      op: 'text',
      object: note,
      field: 'text',
      generation: note,
      update: `update ${String(seq)}`,
      content: richText(String(seq)),
      previous: seq - 1,
    });

  const state = applyEntry(
    applyEntry(boardState([noteObject(note)]), update(11, first)),
    update(12, second),
  );

  expect(state.objects.get(note)?.texts.text).toMatchObject({
    content: richText('12'),
    tail: ['update 11', 'update 12'],
  });
});

it('with a gap before the entry should throw', () => {
  expect(() => applyEntry(boardState(), entry(12, first))).toThrow('does not follow');
});

it('with an entry for a missing object should throw', () => {
  const change = entry(next, first, { op: 'set', object: note, props: { x: 1 }, previous: 1 });

  expect(() => applyEntry(boardState(), change)).toThrow('does not exist');
});

it('with an entry for a missing text field should throw', () => {
  const change = entry(next, first, {
    op: 'text',
    object: note,
    field: 'title',
    generation: note,
    update: '',
    content: richText(''),
    previous: 1,
  });

  expect(() => applyEntry(boardState([noteObject(note)]), change)).toThrow('unknown text field');
});

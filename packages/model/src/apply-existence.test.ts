import { expect, it } from 'vitest';
import { applyTransaction } from './apply.ts';
import { limits } from './limits.ts';
import type { BoardObject } from './objects.ts';
import type { Operation } from './operations.ts';
import {
  accepted,
  apply,
  context,
  first,
  next,
  note,
  second,
  typed,
} from './test-support/applying-to-note.ts';
import {
  boardState,
  createNote,
  noteObject,
  objectOf,
  richText,
  shapeObject,
  transaction,
} from './test-support/factories.ts';

const deletion: Operation = { op: 'delete', object: note };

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

  expect(outcome.deleted[0]?.texts['text']?.content).toEqual(richText('last words'));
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
])('with a later change of %s should overrule a conditional deletion', (_case, changedSeqs) => {
  const object = noteObject(note, {}, { changedSeqs });

  const outcome = accepted(apply([object], [{ op: 'delete', object: note, ifUnchangedSince: 8 }]));

  expect(outcome.state.objects.has(note)).toBe(true);
  expect(outcome.result.overruled).toEqual([{ object: note, cause: 'changed' }]);
});

it.each([
  ['a creation taken back', { ifUnchangedSince: 10, unlessDiscussed: true }, true],
  ['one without a number', { unlessDiscussed: true }, true],
  ['a deletion somebody wanted', { ifUnchangedSince: 10 }, false],
] as const)(
  'with comments of others on the object and %s should decide by that',
  (_case, conditions, isKept) => {
    const outcome = accepted(
      apply([noteObject(note)], [{ op: 'delete', object: note, ...conditions }], {
        discussed: new Set([note]),
      }),
    );

    expect(outcome.state.objects.has(note)).toBe(isKept);
    expect(outcome.result.overruled).toEqual(isKept ? [{ object: note, cause: 'changed' }] : []);
  },
);

it('ZUS-07 AK2: with an object that is gone should not tell that somebody has commented on it', () => {
  const outcome = accepted(
    apply([], [{ op: 'delete', object: note, ifUnchangedSince: 10, unlessDiscussed: true }], {
      discussed: new Set([note]),
    }),
  );

  expect(outcome.result.overruled).toEqual([{ object: note, cause: 'deleted' }]);
});

it('OBJ-02 AK2: with text from someone else should overrule a deletion meant for a blank object', () => {
  const written = accepted(apply([noteObject(note)], [typed('theirs')])).state.objects.get(note);

  const outcome = accepted(
    apply([written ?? noteObject(note)], [{ op: 'delete', object: note, onlyIfBlank: true }]),
  );

  expect(outcome.state.objects.get(note)?.texts['text']?.content).toEqual(richText('theirs'));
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

  expect(outcome.state.objects.get(note)?.texts['text']?.content).toEqual(richText('last words'));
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
])('with an object %s should overrule its restoration', (_case, objects, cause) => {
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
])('with %s should overrule the conversion', (_case, object, conversion) => {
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

import { expect, it } from 'vitest';
import { acceptedResult, applyEntry, applyTransaction, extendChain } from './apply.ts';
import type { Entry, Transaction } from './operations.ts';
import {
  accepted,
  apply,
  context,
  first,
  next,
  note,
  other,
  second,
  typed,
} from './test-support/applying-to-note.ts';
import {
  alice,
  boardState,
  createNote,
  entry,
  noteObject,
  richText,
  testId,
  transaction,
} from './test-support/factories.ts';

it('ZUS-04 AK3: with two own writes on the same base should apply both', () => {
  const chain = new Map<string, number>();
  const write = (id: string, x: number): Transaction =>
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
  const update = (seq: number, id: string): Entry =>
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

  expect(state.objects.get(note)?.texts['text']).toMatchObject({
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

it('with a saved conversion that does not suit its kind any more should still open the board', () => {
  const saved = { ...noteObject(note).props, color: 'glitter', glow: 'soft' };
  const conversion = { op: 'convert', object: note, kind: 'card', props: saved } as const;

  const state = applyEntry(
    boardState([noteObject(note)]),
    entry(11, first, { ...conversion, retained: { width: 'wide' }, previous: 1 }),
  );

  const object = state.objects.get(note);
  expect(object?.kind).toBe('card');
  expect(object?.props).toMatchObject({ color: 'glitter', glow: 'soft', x: saved.x, y: saved.y });
  expect(object?.retained).toEqual({ width: 'wide' });
});

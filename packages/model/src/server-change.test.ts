import { expect, it } from 'vitest';
import { applyEntry } from './apply.ts';
import { entrySchema } from './operations.ts';
import { withProps } from './object-changes.ts';
import { applyServerChange, type NewObject, type ServerOperation } from './server-change.ts';
import { alice, boardState, noteObject, testId } from './test-support/factories.ts';
import { exampleObject } from './example-object.ts';

const note = testId(1);
const other = testId(2);
const change = { transaction: testId(0x101) };
/** The board state of the factories ends with the number 10. */
const next = 11;

function newNote(id = note, x = 0): NewObject {
  const object = noteObject(id, { x });
  if (object.kind !== 'note') throw new Error('It is a note');
  return { id: object.id, kind: object.kind, props: object.props, texts: object.texts };
}

it('with a new object should give it the next number and keep what only the server may write', () => {
  const { state, entry } = applyServerChange(
    boardState(),
    [{ op: 'put', object: newNote() }],
    change,
  );

  expect(state.seq).toBe(next);
  expect(state.objects.get(note)).toMatchObject({ createdSeq: next, props: { author: alice } });
  expect(entry).toEqual({
    seq: next,
    ...change,
    operations: [{ op: 'create', object: state.objects.get(note) }],
  });
});

it('with a known id should replace the object as a whole', () => {
  const before = noteObject(note, { x: 1 }, { changedSeqs: { x: 9 } });

  const { state, deleted } = applyServerChange(
    boardState([before]),
    [{ op: 'put', object: newNote(note, 5) }],
    change,
  );

  expect(state.objects.get(note)).toEqual({
    ...newNote(note, 5),
    createdSeq: next,
    changedSeqs: {},
  });
  expect(deleted).toEqual([]);
});

it('with changed properties should name the change before', () => {
  const before = noteObject(note, {}, { changedSeqs: { color: 9 } });

  const { state, entry } = applyServerChange(
    boardState([before]),
    [{ op: 'set', object: note, props: { y: 7 } }],
    change,
  );

  expect(state.objects.get(note)).toMatchObject({
    props: { y: 7 },
    changedSeqs: { color: 9, y: next },
  });
  expect(entry.operations).toEqual([{ op: 'set', object: note, props: { y: 7 }, previous: 9 }]);
});

it('with a deleted object should hand over its last version', () => {
  const { state, deleted } = applyServerChange(
    boardState([noteObject(note), noteObject(other)]),
    [{ op: 'delete', object: note }],
    change,
  );

  expect([...state.objects.keys()]).toEqual([other]);
  expect(deleted).toEqual([noteObject(note)]);
});

it('with an object that does not exist should throw', () => {
  const operations = [{ op: 'set', object: note, props: { x: 1 } }] as const;

  expect(() => applyServerChange(boardState(), operations, change)).toThrow('does not exist');
});

it.each<[string, ServerOperation]>([
  ['a new object', { op: 'put', object: withProps(noteObject(note), { x: 10_000_001 }) }],
  ['a change', { op: 'set', object: other, props: { x: Number.NaN } }],
])(
  'ZUS-05: with %s nobody could read should throw instead of handing it over',
  (_case, operation) => {
    const state = boardState([noteObject(other)]);

    expect(() => applyServerChange(state, [operation], change)).toThrow('invalid object: note');
  },
);

it('OBJ-12: with a saved card whose address no browser understands should still move it', () => {
  const saved = exampleObject('link_card', note, { url: 'https://a:99999' });

  const { state } = applyServerChange(
    boardState([saved]),
    [{ op: 'set', object: note, props: { y: 7 } }],
    change,
  );

  expect(state.objects.get(note)?.props).toEqual({ ...saved.props, y: 7 });
});

it('with several operations should lead everybody who applies the entry to the same state', () => {
  const before = boardState([noteObject(note), noteObject(other)]);

  const { state, entry } = applyServerChange(
    before,
    [
      { op: 'delete', object: other },
      { op: 'put', object: newNote(testId(3)) },
      { op: 'set', object: note, props: { x: 4 } },
    ],
    change,
  );

  expect([...applyEntry(before, entry).objects]).toEqual([...state.objects]);
});

it('WRK-06 AK3: with a time of showing should carry it in the entry', () => {
  const shownAt = '2026-12-23T10:00:01.000Z';

  const { entry } = applyServerChange(boardState(), [], { ...change, shownAt });

  expect(entrySchema.parse(entry)).toEqual({ seq: next, ...change, operations: [], shownAt });
});

it('with a deleted holder should leave nothing behind that refers to it', () => {
  const holder = noteObject(other);
  const held = noteObject(note, { parent: other });

  const { state, entry } = applyServerChange(
    boardState([holder, held]),
    [{ op: 'delete', object: other }],
    change,
  );

  expect(state.objects.get(note)?.props.parent).toBeNull();
  expect(entry.operations).toMatchObject([
    { op: 'delete', object: other },
    { op: 'set', object: note, props: { parent: null } },
  ]);
});

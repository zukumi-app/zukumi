import { randomUUID } from 'node:crypto';
import {
  boardObjectSchema,
  kinds,
  orderBetween,
  type BoardObject,
  type Entry,
  type EntryOperation,
  type Id,
  type Seq,
} from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { isAnonymous, marksOf } from './marks.ts';

const [mira, jonas] = [randomUUID(), randomUUID()];
const actors = new Map<Seq, Id>([
  [1, mira],
  [2, jonas],
]);

function object(kind: BoardObject['kind'], props: object = {}, retained?: object): BoardObject {
  const place = { x: 0, y: 0, order: orderBetween(null, null) };
  return boardObjectSchema.parse({
    ...{ id: randomUUID(), kind, texts: {}, createdSeq: 0, changedSeqs: {} },
    props: { ...kinds[kind].defaults(), ...place, ...props },
    ...(retained !== undefined && { retained }),
  });
}
const note = (author: Id | null = mira) => object('note', { author });
const entry = (seq: Seq, ...operations: EntryOperation[]): Entry => ({
  seq,
  transaction: randomUUID(),
  operations,
});
const moved = ({ id }: BoardObject, props: Record<string, unknown> = { x: 5 }): EntryOperation => ({
  op: 'set',
  object: id,
  props,
  previous: 0,
});
const created = (added: BoardObject, createdSeq: Seq = 1): EntryOperation => ({
  op: 'create',
  object: { ...added, createdSeq },
});

function markOf(
  about: BoardObject,
  entries: readonly Entry[],
  {
    isIncognito = false,
    isNew = false,
    by = actors,
    unnamed = new Set<Seq>(),
    fromTemplate = new Set<Id>(),
  } = {},
) {
  const objects = new Map(isNew ? [] : [[about.id, about] as const]);
  return marksOf(entries, { objects }, by, { isIncognito, unnamed, fromTemplate }).get(about.id);
}

it('OBJ-15 AK1: with an object created and changed by somebody else should name both', () => {
  const card = object('card');

  const mark = markOf(card, [entry(1, created(card)), entry(2, moved(card))], { isNew: true });

  expect(mark).toMatchObject({ created: mira, changed: jonas, isSealed: false });
});

it('OBJ-15 AK2: with only another place among the layers should count as no change', () => {
  const card = object('card');
  const arranged: EntryOperation = { op: 'arrange', object: card.id, order: 'V1' };

  expect(markOf(card, [entry(1, arranged, moved(card, { order: 'V2' }))])).toBeUndefined();
});

it('OBJ-15 AK2: with a move should count as a change', () => {
  const card = object('card');

  expect(markOf(card, [entry(1, moved(card))])).toMatchObject({ created: null, changed: mira });
});

it('OBJ-15 AK2: with an object brought back should name whoever did it only for a change', () => {
  const card = object('card');

  const mark = markOf(card, [entry(2, created(card, 1))], { isNew: true });

  expect(mark).toMatchObject({ created: null, changed: jonas });
});

it('OBJ-15 AK3: with a card created and deleted during Incognito should seal it, because it can come back', () => {
  const card = object('card');
  const deleted: EntryOperation = { op: 'delete', object: card.id };

  const mark = markOf(card, [entry(1, created(card), deleted)], { isIncognito: true, isNew: true });

  expect(mark).toMatchObject({ created: null, changed: null, isSealed: true });
});

it('OBJ-15 AK3: with a change during Incognito should name nobody and forget who was named before', () => {
  const card = object('card');

  const mark = markOf(card, [entry(1, moved(card))], { isIncognito: true });

  expect(mark).toMatchObject({ created: null, changed: null, isForgotten: true, isSealed: false });
});

it('OBJ-15 AK3: with a card created during Incognito should seal it, because its first change would tell who it was', () => {
  const card = object('card');

  const mark = markOf(card, [entry(1, created(card)), entry(1, moved(card))], {
    isIncognito: true,
    isNew: true,
  });

  expect(mark).toEqual({ created: null, changed: null, isForgotten: false, isSealed: true });
});

it('OBJ-15 AK3: with a card that comes late from Incognito should seal it, also against later changes', () => {
  const card = object('card');

  const mark = markOf(card, [entry(1, created(card)), entry(2, moved(card))], {
    isNew: true,
    unnamed: new Set([1]),
  });

  expect(mark).toEqual({ created: null, changed: null, isForgotten: false, isSealed: true });
});

it('OBJ-15 AK3: with a late change from Incognito should name nobody, but whoever changes it next', () => {
  const card = object('card');
  const unnamed = new Set([1]);

  const late = markOf(card, [entry(1, moved(card))], { unnamed });
  const next = markOf(card, [entry(1, moved(card)), entry(2, moved(card))], { unnamed });

  expect(late).toMatchObject({ created: null, changed: null, isForgotten: true, isSealed: false });
  expect(next).toMatchObject({ changed: jonas, isForgotten: false });
});

it.each([
  ['a note without an author', note(null)],
  ['a card that was such a note', object('card', {}, { author: null })],
])('OBJ-15 AK3: with %s changed after the round should seal it', (_, anonymous) => {
  expect(markOf(anonymous, [entry(1, moved(anonymous))])).toMatchObject({
    changed: null,
    isSealed: true,
  });
});

it('OBJ-15 AK3: with a note from a file, which nobody has written here, should name who changes it', () => {
  const imported = object('note', { author: null, imported: true });

  expect(markOf(imported, [entry(1, moved(imported))])).toMatchObject({ changed: mira });
});

it('OBJ-15 AK2: with a change by the server should name nobody', () => {
  const card = object('card');

  expect(markOf(card, [entry(1, moved(card))], { by: new Map() })).toMatchObject({
    changed: null,
    isForgotten: true,
  });
});

it('OBJ-15 AK1: with a note from a template, which nobody here has written, should name who changes it', () => {
  const taken = note(null);

  const mark = markOf(taken, [entry(1, moved(taken))], { fromTemplate: new Set([taken.id]) });

  expect(mark).toMatchObject({ changed: mira, isSealed: false });
});

it.each([
  ['a note without an author', note(null), true],
  ['a note with an author', note(), false],
  ['a note from a file', object('note', { author: null, imported: true }), false],
  ['a card that was a note without an author', object('card', {}, { author: null }), true],
  [
    'a card that was a note from a file',
    object('card', {}, { author: null, imported: true }),
    false,
  ],
  ['a card that was no note', object('card'), false],
])('WRK-04 AK14: with %s should tell whether nobody may be named', (_, about, expected) => {
  expect(isAnonymous(about)).toBe(expected);
});

it('with a note among many should not walk through all of its properties', () => {
  const known = note(null);
  if (known.kind !== 'note') throw new Error('Only a note has an author');
  const walk = vi.fn((props: object) => Reflect.ownKeys(props));

  isAnonymous({ ...known, props: new Proxy<typeof known.props>(known.props, { ownKeys: walk }) });

  expect(walk).not.toHaveBeenCalled();
});

import { randomUUID } from 'node:crypto';
import {
  emptyTextField,
  kinds,
  limits,
  type BoardState,
  type Id,
  type Operation,
  type Transaction,
  type TransactionRule,
  without,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { applySubmissions, peopleGivenWork, type Knowledge } from './apply-submissions.ts';

const [aylin, jonas] = [randomUUID(), randomUUID()];
const empty: BoardState = { epoch: randomUUID(), seq: 0, objects: new Map() };

function newCard(object: Id = randomUUID()): Transaction {
  const props = { x: 0, y: 0, order: 'V00000', ...kinds.link_card.defaults() };
  return { id: randomUUID(), operations: [{ op: 'create', object, kind: 'link_card', props }] };
}

function knowledgeWith(...rules: TransactionRule[]): Knowledge {
  return {
    rights: new Map([aylin, jonas].map((person) => [person, 'edit'])),
    saved: new Map(),
    deleted: new Map(),
    rulesFor: () => rules,
    media: new Set(),
    accounts: new Set(),
    removedTexts: new Map([['nothing', emptyTextField(aylin)]]),
    objectLimit: limits.objectsPerBoard,
  };
}

it('ZUS-05 AK1: with a transaction that cannot be applied should refuse it alone and report why', () => {
  const broken = randomUUID();
  const failure = new Error('A mistake of ours');
  const rule: TransactionRule = ({ object }) => {
    if (object === broken) throw failure;
    return null;
  };
  const [before, wrong, after, other] = [newCard(), newCard(broken), newCard(), newCard()];

  const { state, results, failures } = applySubmissions(
    empty,
    [
      { actor: aylin, transactions: [before, wrong, after] },
      { actor: jonas, transactions: [other] },
    ],
    knowledgeWith(rule),
  );

  expect(results).toMatchObject([
    [
      { transaction: before.id, status: 'accepted', seq: 1 },
      { transaction: wrong.id, status: 'rejected', reason: 'invalid' },
      { transaction: after.id, status: 'accepted', seq: 2 },
    ],
    [{ transaction: other.id, status: 'accepted', seq: 3 }],
  ]);
  expect(state.objects.size).toBe(3);
  expect(state.objects.has(broken)).toBe(false);
  expect(failures).toEqual([{ transaction: wrong.id, error: failure }]);
});

const place = { x: 0, y: 0, order: 'V00000' };
const note = randomUUID();
const newNote: Operation = {
  ...{ op: 'create', object: note, kind: 'note' },
  props: { ...without(kinds.note.defaults(), 'author'), ...place },
};
const newShape: Operation = {
  ...{ op: 'create', object: note, kind: 'shape' },
  props: { ...kinds.shape.defaults(), ...place },
};
const remove: Operation = { op: 'delete', object: note };
const restore: Operation = { op: 'restore', object: note };
const toNote: Operation = { op: 'convert', object: note, kind: 'note' };
const toCard: Operation = { op: 'convert', object: note, kind: 'card' };

const made = (...operations: Operation[]): Transaction => ({ id: randomUUID(), operations });
/** From a round that no longer keeps the name from what arrives. */
const madeInRound = (...operations: Operation[]): Transaction => ({
  ...made(...operations),
  unnamedBy: randomUUID(),
});

const waysBack: readonly [string, readonly Transaction[]][] = [
  ['deleted and restored', [made(remove), madeInRound(restore)]],
  ['turned into a card and back', [made(toCard), madeInRound(toNote)]],
  ['deleted as a card and restored', [made(toCard), made(remove), madeInRound(restore, toNote)]],
];

it.each(
  waysBack.flatMap(([way, changes]) => [
    { way, changes, time: 'after', isUnnamed: false, name: 'with a name', author: aylin },
    { way, changes, time: 'during', isUnnamed: true, name: 'with a name', author: aylin },
    { way, changes, time: 'after', isUnnamed: false, name: 'without a name', author: null },
  ]),
)(
  'WRK-04 AK15: with a note $name $way $time a round without names should leave its author as it was',
  ({ changes, isUnnamed, author }) => {
    const { state } = applySubmissions(empty, [{ actor: aylin, transactions: [made(newNote)] }], {
      ...knowledgeWith(),
      isUnnamed: author === null,
    });

    const { results, state: changed } = applySubmissions(
      state,
      [{ actor: jonas, transactions: changes }],
      { ...knowledgeWith(), isUnnamed },
    );

    expect(results.flat().map(({ status }) => status)).toEqual(changes.map(() => 'accepted'));
    expect(changed.objects.get(note)).toMatchObject({ kind: 'note', props: { author } });
  },
);

it.each<[string, readonly Transaction[]]>([
  ['a new note', [madeInRound(newNote)]],
  ['a shape turned into a note', [made(newShape), madeInRound(toNote)]],
  ['a note created, deleted and restored at once', [madeInRound(newNote, remove, restore)]],
  ['a shape restored as a note', [made(newShape), made(remove), madeInRound(restore, toNote)]],
  [
    'a shape restored before and turned into a note',
    [made(newShape), made(remove), made(restore), madeInRound(toNote)],
  ],
  ['a note created and deleted at once', [madeInRound(newNote, remove)]],
  ['a note created and turned into a card at once', [madeInRound(newNote, toCard)]],
  ['a shape turned into a note and a card at once', [made(newShape), madeInRound(toNote, toCard)]],
  ['a shape deleted as a note', [made(newShape), madeInRound(toNote, remove)]],
])(
  'WRK-04 AK15: with %s by a change from an old round should refuse it instead of naming somebody',
  (_change, transactions) => {
    const { results } = applySubmissions(empty, [{ actor: jonas, transactions }], knowledgeWith());

    expect(results.flat().at(-1)).toMatchObject({ status: 'rejected', reason: 'locked_by_round' });
  },
);

it.each([
  { time: 'just over', knows: true },
  { time: 'long over', knows: false },
])(
  'WRK-04 AK15: with a change from a round that is $time should tell who made it, and that nobody may be named',
  ({ knows }) => {
    const [late, usual] = [madeInRound(newShape), made(remove)];

    const { actors, unnamed } = applySubmissions(
      empty,
      [
        { actor: jonas, transactions: [late] },
        { actor: aylin, transactions: [usual] },
      ],
      { ...knowledgeWith(), unnamedRounds: new Set(knows ? [late.unnamedBy ?? ''] : []) },
    );

    expect([...actors]).toEqual([
      [1, jonas],
      [2, aylin],
    ]);
    expect([...unnamed]).toEqual([1]);
  },
);

it('OBJ-09 AK3: with people given work should look up all of them, but nobody taken off', () => {
  const [added, removed, only] = [randomUUID(), randomUUID(), randomUUID()];
  const props = {
    assignee: only,
    [`assignees/${added}`]: { rank: 'V00000' },
    [`assignees/${removed}`]: null,
  };
  const operations: Operation[] = [{ op: 'set', object: note, props }];

  const people = peopleGivenWork([
    { actor: aylin, transactions: [{ id: randomUUID(), operations }] },
  ]);

  expect(people).toEqual([only, added]);
});

import {
  kinds,
  orderBetween,
  type BoardObject,
  type BoardState,
  type Entry,
  type EntryOperation,
  type Id,
} from '@zukumi/model';
import { assigneeProperty } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { newAssignments } from './new-assignments.ts';

const [mira, jonas, card, other] = ['mira', 'jonas', 'card', 'other'] as const;
const ada = '00000000-0000-4000-8000-000000000001';
const emil = '00000000-0000-4000-8000-000000000002';
const actors = new Map([
  [1, mira],
  [2, mira],
]);

function cardOf(id: Id, assignee: Id | null): BoardObject {
  const props = { ...kinds.card.defaults(), x: 0, y: 0, order: orderBetween(null, null), assignee };
  return { id, kind: 'card', props, texts: {}, createdSeq: 0, changedSeqs: {} };
}

function board(assignee: Id | null): BoardState {
  const objects = [card, other].map((id) => [id, cardOf(id, assignee)] as const);
  return { epoch: 'epoch', seq: 0, objects: new Map(objects) };
}

function entry(seq: number, ...operations: EntryOperation[]): Entry {
  return { seq, transaction: 'step', operations };
}

const giveTo = (person: Id | null, object: Id = card): EntryOperation => ({
  op: 'set',
  object,
  props: { assignee: person },
  previous: 0,
});

it('OBJ-09 AK2: with a card given to somebody should name the person and the card', () => {
  expect(newAssignments([entry(1, giveTo(jonas))], board(null), actors)).toEqual([
    { person: jonas, object: card },
  ]);
});

it.each([
  ['a card taken for oneself', entry(1, giveTo(mira)), null],
  ['a card given back', entry(1, giveTo(null)), jonas],
  ['a card the person has already', entry(1, giveTo(jonas)), jonas],
  [
    'another change of the card',
    entry(1, { op: 'set', object: card, props: { x: 4 }, previous: 0 }),
    jonas,
  ],
  ['a change by the server', entry(9, giveTo(jonas)), null],
  ['a card that comes back', entry(1, { op: 'create', object: cardOf(card, jonas) }), null],
  ['a card deleted at once', entry(1, giveTo(jonas), { op: 'delete', object: card }), null],
])('OBJ-09 AK2: with %s should tell nobody', (_case, change, before) => {
  expect(newAssignments([change], board(before), actors)).toEqual([]);
});

const add = (person: Id, isAdded = true): EntryOperation => ({
  ...{ op: 'set', object: card, previous: 0 },
  props: { [assigneeProperty(person)]: isAdded ? { rank: 'V00000' } : null },
});

it('OBJ-09 AK2: with two people added to a card should tell both of them', () => {
  expect(newAssignments([entry(1, add(ada), add(emil))], board(jonas), actors)).toEqual([
    { person: ada, object: card },
    { person: emil, object: card },
  ]);
});

it.each([
  ['moved from the one place to the other', { ...add(ada), props: moved(ada) }, ada],
  ['added and taken off at once', add(ada, false), null],
])('OBJ-09 AK2: with somebody %s should tell nobody', (_case, change, before) => {
  const entries = [entry(1, add(ada)), entry(2, change)];

  expect(newAssignments(entries, board(before), actors)).toEqual([]);
});

it('OBJ-09 AK2: with somebody added in both places should tell them once', () => {
  const entries = [entry(1, giveTo(ada)), entry(2, add(ada))];

  expect(newAssignments(entries, board(null), actors)).toEqual([{ person: ada, object: card }]);
});

it('OBJ-09 AK2: with somebody adding themselves should tell nobody', () => {
  expect(newAssignments([entry(1, add(ada))], board(null), new Map([[1, ada]]))).toEqual([]);
});

function moved(person: Id): Record<string, unknown> {
  return { assignee: null, [assigneeProperty(person)]: { rank: 'V00000' } };
}

it('OBJ-09 AK2: with several changes at once should count the last one of each object', () => {
  const entries = [entry(1, giveTo(jonas), giveTo(jonas, other)), entry(2, giveTo(null))];

  expect(newAssignments(entries, board(null), actors)).toEqual([{ person: jonas, object: other }]);
});

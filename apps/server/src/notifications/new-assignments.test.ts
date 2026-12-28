import {
  kinds,
  orderBetween,
  type BoardObject,
  type BoardState,
  type Entry,
  type EntryOperation,
  type Id,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { newAssignments } from './new-assignments.ts';

const [mira, jonas, card, other] = ['mira', 'jonas', 'card', 'other'] as const;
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

it('OBJ-09 AK2: with several changes at once should count the last one of each object', () => {
  const entries = [entry(1, giveTo(jonas), giveTo(jonas, other)), entry(2, giveTo(null))];

  expect(newAssignments(entries, board(null), actors)).toEqual([{ person: jonas, object: other }]);
});

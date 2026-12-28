import { type BoardObject, type Id, isAssignable, type Assignable } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import { assignedCounts } from './assigning';
import {
  isInCharge,
  isMixed,
  moveAssignee,
  peopleToChoose,
  suggestedPeople,
} from './changing-assignee';

const person = (id: string): PersonRef => ({ id, name: id, color: 'ocean', label: null });
const [mira, tom, aylin, former] = [
  person('mira'),
  person('tom'),
  person('aylin'),
  person('former'),
];
const onBoard = { people: [mira, tom, aylin, former], assignable: ['mira', 'tom', 'aylin'] };

function assignable(object: BoardObject): Assignable & BoardObject {
  if (!isAssignable(object)) throw new Error('Nobody can take care of it');
  return object;
}
const given = (assignee: Id | null, kind: 'note' | 'card' | 'shape' = 'note') =>
  assignable(boardObject(kind, { assignee }));

it('OBJ-09 AK3: with nobody in charge should offer who is here and all others with access', () => {
  const choice = peopleToChoose([given(null)], [mira, tom], onBoard);

  expect(choice).toEqual({ here: [mira, tom], away: [aylin] });
});

it('OBJ-09 AK3: with somebody without access in charge should offer them as well, so that a click takes it back', () => {
  const choice = peopleToChoose([given('former')], [mira, tom], onBoard);

  expect(choice.away).toEqual([aylin, former]);
});

it('OBJ-09 AK3: with the list not there yet should offer who is here', () => {
  const choice = peopleToChoose([given(null)], [mira, tom], { people: [], assignable: [] });

  expect(choice).toEqual({ here: [mira, tom], away: [] });
});

it('OBJ-09 AK6, WRK-09 AK9: with notes, cards and shapes on the board should count them for each person', () => {
  const view = viewOf(
    given('tom'),
    given('tom', 'card'),
    given('tom', 'shape'),
    given('mira'),
    given(null),
    boardObject('text'),
  );

  expect([...assignedCounts(view)]).toEqual([
    ['tom', 3],
    ['mira', 1],
  ]);
});

it.each([
  ['nobody chosen before', [], [], ['zoe', 'tom', 'aylin']],
  ['two chosen before', ['yuri', 'aylin'], [], ['yuri', 'aylin', 'zoe']],
  ['somebody shown already', ['yuri'], ['ben'], ['ben', 'yuri', 'zoe']],
  ['somebody chosen who is gone', ['gone'], [], ['zoe', 'tom', 'aylin']],
])('OBJ-09 AK6: with %s should suggest the likely people', (_, recent, shown, expected) => {
  const people = ['aylin', 'ben', 'tom', 'yuri', 'zoe'].map(person);
  const counts = new Map([
    ['tom', 1],
    ['zoe', 3],
  ]);

  const suggested = suggestedPeople(people, {
    count: 3,
    recent,
    counts,
    shown: shown.map(person),
  });

  expect(suggested.map(({ id }) => id)).toEqual(expected);
});

it.each([
  ['the same person', ['tom', 'tom'], true, false],
  ['two people', ['tom', 'mira'], false, true],
  ['one of them free', ['tom', null], false, true],
  ['nobody', [null, null], false, false],
] as const)(
  'OBJ-09 AK3: with %s in charge should tell whether all agree',
  (_, assignees, isTom, mixed) => {
    const objects = assignees.map((assignee) => given(assignee));

    expect([isInCharge('tom', objects), isMixed(objects)]).toEqual([isTom, mixed]);
  },
);

it('WRK-09 AK8: with a name dropped on another object should hand it over', () => {
  const [from, onto] = [given('mira'), given('tom', 'card')];

  expect(moveAssignee(from, onto)).toEqual([
    { op: 'set', object: from.id, props: { assignee: null } },
    { op: 'set', object: onto.id, props: { assignee: 'mira' } },
  ]);
});

it('OBJ-09 AK6: with people in charge of equally many notes should keep them in the order of the list', () => {
  const suggested = suggestedPeople([mira, tom, aylin], {
    count: 3,
    recent: [],
    counts: new Map([
      ['aylin', 2],
      ['tom', 2],
    ]),
    shown: [],
  });

  expect(suggested.map(({ id }) => id)).toEqual(['tom', 'aylin', 'mira']);
});

import { describe, expect, it } from 'vitest';
import {
  addedAssignee,
  assigneesOf,
  isAssignable,
  peopleNamedBy,
  removedAssignees,
  type Assignable,
} from './assignable.ts';
import type { Id } from './base.ts';
import { copyObjects } from './copy.ts';
import { standaloneCopies } from './copies.ts';
import { assigneeProperty } from './kinds/assignees.ts';
import { kindDefinition } from './kinds/index.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import type { Operation } from './operations.ts';
import { acceptedBy, applyTo } from './test-support/applying.ts';
import {
  alice,
  bob,
  createOperationOf,
  idSource,
  noteObject,
  objectOf,
  testId,
} from './test-support/factories.ts';

const id = testId(1);
const carol = testId(0xc);
const accounts = new Set([alice, bob, carol]);
const kindsWithPeople = ['note', 'card', 'shape'] as const;

function assignable(object: BoardObject | undefined): Assignable {
  if (object === undefined || !isAssignable(object)) throw new Error('Nobody can take care of it');
  return object;
}

const entry = (person: Id, rank = 'V00000'): Record<string, unknown> => ({
  [assigneeProperty(person)]: { rank },
});
const entries = (people: readonly Id[]): Record<string, unknown> =>
  Object.fromEntries(people.map((person) => [assigneeProperty(person), { rank: 'V00000' }]));
const noteOf = (props: Record<string, unknown> = {}): Assignable =>
  assignable(withProps(noteObject(id), props));
const set = (props: Record<string, unknown>): Operation => ({ op: 'set', object: id, props });
const after = (object: BoardObject, ...operations: Operation[]): Assignable =>
  assignable(acceptedBy([object], operations, { accounts }).state.objects.get(id));

describe('who takes care of an object', () => {
  it('OBJ-09 AK3: with a person from before there could be several should name them first', () => {
    const note = noteOf({ assignee: carol, ...entry(bob, 'V00001'), ...entry(alice, 'V00000') });

    expect(assigneesOf(note)).toEqual([carol, alice, bob]);
  });

  it('OBJ-09 AK3: with the same person in both places should name them once', () => {
    expect(
      assigneesOf(noteOf({ assignee: bob, ...entry(alice), ...entry(bob, 'V00001') })),
    ).toEqual([bob, alice]);
  });

  it('WRK-09 AK1: with a note should name its writer and everybody in charge', () => {
    expect(peopleNamedBy(noteOf({ assignee: carol, ...entry(bob) }))).toEqual([alice, carol, bob]);
  });

  it('WRK-09 AK1: with somebody taken off should not name them any more', () => {
    expect(peopleNamedBy(noteOf({ [assigneeProperty(bob)]: null }))).toEqual([alice]);
  });
});

describe('changing who takes care of it', () => {
  it('OBJ-09 AK3: with a person added should put them behind the others', () => {
    const note = after(noteOf(entry(bob)), set(addedAssignee(noteOf(entry(bob)), alice)));

    expect(assigneesOf(note)).toEqual([bob, alice]);
  });

  it('OBJ-09 AK3: with a person who takes care of it already should change nothing', () => {
    expect(
      [noteOf({ assignee: bob }), noteOf(entry(bob))].map((note) => addedAssignee(note, bob)),
    ).toEqual([{}, {}]);
  });

  it('OBJ-09 AK3: with ten people should add nobody', () => {
    const nine = Array.from({ length: 9 }, (_, index) => testId(100 + index));

    expect(addedAssignee(noteOf({ assignee: bob, ...entries(nine) }), alice)).toEqual({});
  });

  it('OBJ-09 AK3: with one person taken off should keep the others', () => {
    const note = noteOf({ assignee: bob, ...entry(alice), ...entry(carol, 'V00001') });

    expect(assigneesOf(after(note, set(removedAssignees(note, [bob, alice]))))).toEqual([carol]);
  });

  it('OBJ-09 AK3: with nobody wanted should take off everybody, wherever they stand', () => {
    const note = noteOf({ assignee: bob, ...entry(bob), ...entry(alice) });

    expect(assigneesOf(after(note, set(removedAssignees(note))))).toEqual([]);
  });

  it('OBJ-09 AK4: with two people giving a note away at once should keep both', () => {
    const note = noteOf();
    const [one, other] = [addedAssignee(note, bob), addedAssignee(note, alice)].map(set);

    expect(assigneesOf(after(note, ...[one, other].filter((each) => each !== undefined)))).toEqual([
      alice,
      bob,
    ]);
  });

  it('OBJ-09 AK4: with somebody taken off while another is added should keep the new one', () => {
    const note = noteOf(entry(alice));

    const changed = after(
      note,
      set(removedAssignees(note, [alice])),
      set(addedAssignee(note, bob)),
    );

    expect(assigneesOf(changed)).toEqual([bob]);
  });
});

describe('what the server accepts', () => {
  it.each(kindsWithPeople)('OBJ-09 AK3: with a %s should take people with access only', (kind) => {
    const statuses = [accounts, new Set<Id>()].map(
      (known) =>
        applyTo([objectOf(kind, id)], [set(entry(bob))], { accounts: known }).result.status,
    );

    expect(statuses).toEqual(['accepted', 'rejected']);
  });

  it('OBJ-09 AK3: with a person who has lost access should still let go of them', () => {
    const operation = set({ [assigneeProperty(bob)]: null });

    expect(applyTo([noteOf(entry(bob))], [operation]).result.status).toBe('accepted');
  });

  it('OBJ-09 AK3: with an eleventh person should refuse the change', () => {
    const people = Array.from({ length: 11 }, (_, index) => testId(100 + index));

    expect(
      applyTo([noteOf()], [set(entries(people))], { accounts: new Set(people) }).result,
    ).toMatchObject({
      status: 'rejected',
      reason: 'limit_reached',
    });
  });

  it('OBJ-09 AK3: with a copy from another board should leave out people without access', () => {
    const props = { x: 0, y: 0, order: 'V00000', ...entry(bob), ...entry(carol) };
    const creation = createOperationOf(id, 'card', { ...defaultsOfCard(), ...props });

    const { state } = acceptedBy([], [creation], { accounts: new Set([carol]) });

    expect(assigneesOf(assignable(state.objects.get(id)))).toEqual([carol]);
    expect(JSON.stringify(state.objects.get(id))).not.toContain(bob);
  });

  it.each([{ rank: 'no key' }, { rank: 'V00000', note: 'x' }, true])(
    'OBJ-09: with %j in place of a person should refuse it',
    (value) => {
      const operation = set({ [assigneeProperty(bob)]: value });

      expect(applyTo([noteOf()], [operation], { accounts }).result.status).toBe('rejected');
    },
  );
});

describe('copies', () => {
  const people = { assignee: carol, ...entry(bob), [assigneeProperty(alice)]: null };
  const objects = kindsWithPeople.map((kind) => withProps(objectOf(kind, id), people));
  const objectsWithoutWriter = objects.map((object) =>
    object.kind === 'note' ? withProps(object, { author: null }) : object,
  );
  const traces = [alice, bob, carol];

  it('OBJ-09 AK5: with a duplicate should keep everybody in charge', () => {
    const { objects: copies } = copyObjects(objects, { newId: idSource(), people: 'kept' });

    expect(copies.map(assigneesOf)).toEqual([
      [carol, bob],
      [carol, bob],
      [carol, bob],
    ]);
  });

  it('BRD-06 AK4: with a template should leave no trace of anybody', () => {
    const { objects: copies } = copyObjects(objectsWithoutWriter, {
      newId: idSource(),
      people: 'left_out',
    });

    expect(traces.filter((person) => JSON.stringify(copies).includes(person))).toEqual([]);
  });

  it('OBJ-09 AK5: with the clipboard or a preview should leave no trace of anybody', () => {
    const copies = JSON.stringify(standaloneCopies(objectsWithoutWriter, () => undefined));

    expect(traces.filter((person) => copies.includes(person))).toEqual([]);
  });
});

function defaultsOfCard(): object {
  return kindDefinition('card').defaults();
}

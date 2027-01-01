import { assigneesOf, type Assignable, type Id, type Operation } from '@zukumi/model';
import {
  addedAssignee,
  removedAssignees,
  type PeopleOnBoard,
  type PersonRef,
} from '@zukumi/model/service';
import type { PeopleToChoose } from './assigning';

/** Puts a person in charge of the objects as well. Leaves out where they are, or where nobody more fits. */
export function assignTo(person: Id, objects: readonly Assignable[]): Operation[] {
  return changing(objects, (object) => addedAssignee(object, person));
}

/** Takes one person off the objects, or everybody. */
export function release(person: Id | null, objects: readonly Assignable[]): Operation[] {
  return changing(objects, (object) =>
    removedAssignees(object, person === null ? undefined : [person]),
  );
}

function changing(
  objects: readonly Assignable[],
  propsFor: (object: Assignable) => Record<string, unknown>,
): Operation[] {
  return objects.flatMap((object): Operation[] => {
    const props = propsFor(object);
    return Object.keys(props).length === 0 ? [] : [{ op: 'set', object: object.id, props }];
  });
}

/** Takes the person off an object, and puts them in charge of the one they are dropped on. */
export function moveAssignee(person: Id, from: Assignable, onto: Assignable | null): Operation[] {
  if (onto?.id === from.id) return [];
  const taken = onto === null ? [] : assignTo(person, [onto]);
  const isFull = onto !== null && taken.length === 0 && !isInCharge(person, [onto]);
  // Otherwise nobody would take care of either of them.
  return isFull ? [] : [...release(person, [from]), ...taken];
}

/** Whether the person takes care of every single one of the objects. */
export function isInCharge(person: Id, objects: readonly Assignable[]): boolean {
  return objects.length > 0 && objects.every((object) => assigneesOf(object).includes(person));
}

/** Whether the person could not be added to any of the objects, because there are too many already. */
export function isRefused(person: Id, objects: readonly Assignable[]): boolean {
  return !isInCharge(person, objects) && assignTo(person, objects).length === 0;
}

export type Share = 'all' | 'some' | 'none';

/** Of how many of the objects the person takes care. */
export function shareOf(person: Id, objects: readonly Assignable[]): Share {
  if (isInCharge(person, objects)) return 'all';
  return objects.some((object) => assigneesOf(object).includes(person)) ? 'some' : 'none';
}

/** Whether nobody takes care of any of the objects. */
export function areFree(objects: readonly Assignable[]): boolean {
  return objects.every((object) => assigneesOf(object).length === 0);
}

/** Whether the objects have different people in charge, or only some have one. */
export function isMixed(objects: readonly Assignable[]): boolean {
  return new Set(objects.map((object) => assigneesOf(object).toSorted().join(' '))).size > 1;
}

export function peopleToChoose(
  objects: readonly Assignable[],
  present: readonly PersonRef[],
  { people, assignable }: PeopleOnBoard,
): PeopleToChoose {
  const here = new Set(present.map(({ id }) => id));
  const offered = new Set([...assignable, ...objects.flatMap(assigneesOf)]);
  return { here: present, away: people.filter(({ id }) => !here.has(id) && offered.has(id)) };
}

/** Each person once, in the place where they come first. Lists loaded at different times do not share their entries. */
export function eachOnce(people: readonly PersonRef[]): PersonRef[] {
  return [...new Map(people.map((person) => [person.id, person])).values()];
}

/**
 * The few people somebody is likely to mean: those they have chosen last, then those with the most
 * notes on the board, then the others as they come. Whoever has been shown already keeps the place.
 */
export function suggestedPeople(
  people: readonly PersonRef[],
  {
    count,
    recent,
    counts,
    shown,
  }: {
    readonly count: number;
    readonly recent: readonly Id[];
    readonly counts: ReadonlyMap<Id, number>;
    readonly shown: readonly PersonRef[];
  },
): PersonRef[] {
  const kept = shown.slice(0, count);
  const keptIds = new Set(kept.map(({ id }) => id));
  const byId = new Map(people.map((person) => [person.id, person]));
  const chosenBefore = recent.flatMap((id) => byId.get(id) ?? []);
  const busiest = people
    .flatMap((person) => {
      const times = counts.get(person.id);
      return times === undefined ? [] : [{ person, times }];
    })
    .toSorted((a, b) => b.times - a.times)
    .map(({ person }) => person);
  const others = new Set([...chosenBefore, ...busiest, ...people]);
  return [...kept, ...[...others].filter(({ id }) => !keptIds.has(id))].slice(0, count);
}

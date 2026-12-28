import type { Assignable, Id, Operation } from '@zukumi/model';
import type { PeopleOnBoard, PersonRef } from '@zukumi/model/service';
import type { PeopleToChoose } from './assigning';

/** Puts a person in charge of the objects, or nobody. Leaves out what is like that already. */
export function assignTo(person: Id | null, objects: readonly Assignable[]): Operation[] {
  return objects
    .filter(({ props }) => props.assignee !== person)
    .map(({ id }) => ({ op: 'set', object: id, props: { assignee: person } }));
}

/** Takes the person off an object, and puts them in charge of the one they are dropped on. */
export function moveAssignee(from: Assignable, onto: Assignable | null): Operation[] {
  if (onto?.id === from.id) return [];
  const taken = onto === null ? [] : assignTo(from.props.assignee, [onto]);
  return [...assignTo(null, [from]), ...taken];
}

/** Whether the person takes care of every single one of the objects. */
export function isInCharge(person: Id | null, objects: readonly Assignable[]): boolean {
  return objects.length > 0 && objects.every(({ props }) => props.assignee === person);
}

/** Whether the objects have different people in charge, or only some have one. */
export function isMixed(objects: readonly Assignable[]): boolean {
  return new Set(objects.map(({ props }) => props.assignee)).size > 1;
}

export function peopleToChoose(
  objects: readonly Assignable[],
  present: readonly PersonRef[],
  { people, assignable }: PeopleOnBoard,
): PeopleToChoose {
  const here = new Set(present.map(({ id }) => id));
  const offered = new Set<Id | null>([
    ...assignable,
    ...objects.map(({ props }) => props.assignee),
  ]);
  return { here: present, away: people.filter(({ id }) => !here.has(id) && offered.has(id)) };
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

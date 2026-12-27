import {
  isAssignable,
  type Assignable,
  type DocumentView,
  type Id,
  type Operation,
  type PeopleOnBoard,
  type PersonRef,
} from '@zukumi/model';

/**
 * Whether people can be put in charge on a board. While it is off, those who are stay and can only be
 * taken off. While nobody may be named, nothing of it exists.
 */
export type AssigningState = 'on' | 'off' | 'unnamed';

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

export interface PeopleToChoose {
  /** Everybody who is here, the own person first. */
  readonly here: readonly PersonRef[];
  /** Everybody else with access to the board, and whoever is in charge without having it any more. */
  readonly away: readonly PersonRef[];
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

/** How many objects each person takes care of. */
export function assignedCounts(view: DocumentView): ReadonlyMap<Id, number> {
  const counts = new Map<Id, number>();
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object === undefined || !isAssignable(object)) continue;
    const { assignee } = object.props;
    if (assignee !== null) counts.set(assignee, (counts.get(assignee) ?? 0) + 1);
  }
  return counts;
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
      const count = counts.get(person.id);
      return count === undefined ? [] : [{ person, count }];
    })
    .toSorted((a, b) => b.count - a.count)
    .map(({ person }) => person);
  const others = new Set([...chosenBefore, ...busiest, ...people]);
  return [...kept, ...[...others].filter(({ id }) => !keptIds.has(id))].slice(0, count);
}

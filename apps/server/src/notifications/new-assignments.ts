import { assigneesOf, type BoardState, type Entry, type Id, type Seq } from '@zukumi/model';
import { isAssigneeProperty } from '@zukumi/model/service';

export interface Assignment {
  readonly person: Id;
  readonly object: Id;
}

/** The last change of a property that names somebody. */
interface Change {
  readonly person: unknown;
  readonly actor: Id | undefined;
}

/**
 * Who has been made responsible for something by somebody else, each person once for an object. The
 * last change counts. What comes back or was brought along belonged to the person before.
 */
export function newAssignments(
  entries: readonly Entry[],
  before: BoardState,
  actors: ReadonlyMap<Seq, Id>,
): Assignment[] {
  const latest = new Map<Id, Map<string, Change>>();
  for (const { seq, operations } of entries) {
    for (const operation of operations) {
      if (operation.op === 'delete') latest.delete(operation.object);
      if (operation.op !== 'set') continue;
      const changes = changesIn(operation.props, actors.get(seq));
      const earlier = latest.get(operation.object) ?? [];
      latest.set(operation.object, new Map([...earlier, ...changes]));
    }
  }
  return [...latest].flatMap(([object, changes]) => {
    const known = before.objects.get(object);
    const people = new Set(known === undefined ? [] : assigneesOf(known));
    return [...changes.values()].flatMap(({ person, actor }) => {
      if (typeof person !== 'string' || actor === undefined || actor === person) return [];
      if (people.has(person)) return [];
      people.add(person);
      return [{ person, object }];
    });
  });
}

function changesIn(props: object, actor: Id | undefined): [name: string, change: Change][] {
  return Object.entries(props).flatMap(([name, value]: [string, unknown]) => {
    if (name === 'assignee') return [[name, { person: value, actor }]];
    if (!isAssigneeProperty(name)) return [];
    const person = value === null ? null : name.slice(name.indexOf('/') + 1);
    return [[name, { person, actor }]];
  });
}

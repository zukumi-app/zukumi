import type { Id } from './base.ts';
import { entriesOf } from './kinds/definition.ts';
import { assignedPeople, assigneeProperty, isAssigneeProperty } from './kinds/assignees.ts';
import type { ObjectKind } from './kinds/index.ts';
import { limits } from './limits.ts';
import { withSentProps, type BoardObject, type ObjectOf } from './objects.ts';
import { orderBetween } from './order.ts';

const assignableKinds = ['note', 'card', 'shape'] as const satisfies readonly ObjectKind[];
type AssignableKind = (typeof assignableKinds)[number];
export type Assignable = { [K in AssignableKind]: ObjectOf<K> }[AssignableKind];

/** Whether somebody can take care of the object. A pad only names who may take notes from it. */
export function isAssignable(object: BoardObject): object is Assignable {
  return assignableKinds.some((kind) => kind === object.kind);
}

/** Everybody who takes care of the object, in the order they are shown. */
export function assigneesOf(object: BoardObject): readonly Id[] {
  return isAssignable(object) ? assignedPeople(object.props) : [];
}

/** Everybody the properties name: who has written it, takes care of it or is shown by it. */
export function peopleNamedBy(object: BoardObject): Id[] {
  const { props } = object;
  const named = [
    'author' in props ? props.author : null,
    // A pad has one as well.
    'assignee' in props ? props.assignee : null,
    'person' in props ? props.person : null,
  ];
  return [...new Set([...named.filter((id) => id !== null), ...assigneesOf(object)])];
}

/** What to set so that the person takes care of the object as well. Nothing if they do or nobody more fits. */
export function addedAssignee(object: Assignable, person: Id): Record<string, unknown> {
  const people = assignedPeople(object.props);
  if (people.includes(person) || people.length >= limits.assigneesPerObject) return {};
  const ranks = entriesOf(object.props, 'assignees').map(({ value }) => value.rank);
  return { [assigneeProperty(person)]: { rank: orderBetween(ranks.at(-1) ?? null, null) } };
}

/** What to set so that these people do not take care of the object any more. */
export function removedAssignees(
  { props }: Assignable,
  people: readonly Id[] = assignedPeople(props),
): Record<string, null> {
  const entries = entriesOf(props, 'assignees').filter(({ id }) => people.includes(id));
  return {
    ...Object.fromEntries(entries.map(({ id }) => [assigneeProperty(id), null] as const)),
    ...(props.assignee !== null && people.includes(props.assignee) && { assignee: null }),
  };
}

/** The object as it is once this person does not take care of it any more. */
export function withoutAssignee(object: Assignable, person: Id): Assignable {
  return withSentProps(object, removedAssignees(object, [person]));
}

/** The object without a trace of those people, not even that they once took care of it. */
export function withoutAssignees<Whole extends { readonly props: object }>(
  object: Whole,
  isLeftOut: (person: Id) => boolean = () => true,
): Whole {
  const names = Object.keys(object.props).filter(
    (name) => isAssigneeProperty(name) && isLeftOut(name.slice(name.indexOf('/') + 1)),
  );
  if (names.length === 0) return object;
  const copy = withSentProps(object, {});
  for (const name of names) Reflect.deleteProperty(copy.props, name);
  return copy;
}

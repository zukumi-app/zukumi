import type { ServerContext } from './apply-context.ts';
import type { Id, Seq } from './base.ts';
import { isAssigneeProperty } from './kinds/assignees.ts';
import { hasProperty, kindDefinition } from './kinds/index.ts';
import { limits } from './limits.ts';
import { propsOf, type BoardObject } from './objects.ts';
import { lastChange, lastOwnWrite, type OwnWrites } from './writes.ts';

export function hasTooManyEntries(object: BoardObject): boolean {
  const props = propsOf(object);
  return Object.entries(kindDefinition(object.kind).collections).some(([collection, { most }]) => {
    const names = Object.keys(props).filter((name) => name.startsWith(`${collection}/`));
    const count = names.filter((name) => props[name] !== null).length;
    return count > most || names.length > limits.collectionEntries;
  });
}

/** Images and accounts live outside of the document, so only the server knows them. */
export function namesOnlyKnown(
  { kind }: BoardObject,
  props: Readonly<Record<string, unknown>>,
  { media, accounts }: ServerContext,
): boolean {
  const isKnown = (name: string, known: ReadonlySet<unknown>): boolean => {
    const id = props[name];
    return id === undefined || id === null || known.has(id);
  };
  return (
    (kind !== 'image' || isKnown('media', media)) &&
    (!hasProperty(kind, 'assignee') || isKnown('assignee', accounts)) &&
    addedAssignees(props).every((person) => accounts.has(person))
  );
}

/**
 * Whether somebody else has locked the object since the condition. Whoever locks it wants it to stay as
 * it is from then on.
 */
export function isLockedSince(
  own: OwnWrites,
  object: BoardObject,
  condition: Seq | undefined,
): boolean {
  return object.props.locked && !isUnchanged(own, object, 'locked', condition);
}

/** Whom the properties make responsible. Taking somebody off is always possible. */
function addedAssignees(props: Readonly<Record<string, unknown>>): Id[] {
  return Object.keys(props).flatMap((name) =>
    isAssigneeProperty(name) && props[name] !== null ? [name.slice(name.indexOf('/') + 1)] : [],
  );
}

/** Without a condition every write applies. Earlier own writes never stand in the way. */
export function isUnchanged(
  own: OwnWrites,
  object: BoardObject,
  property: string,
  condition: Seq | undefined,
): boolean {
  if (condition === undefined) return true;
  return (
    lastChange(object, property) <= Math.max(condition, lastOwnWrite(own, object.id, property))
  );
}

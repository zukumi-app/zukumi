import type { ServerContext } from './apply-context.ts';
import type { Seq } from './base.ts';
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
    (kind !== 'person_figure' || isKnown('person', accounts))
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

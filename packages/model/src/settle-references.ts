import type { Id } from './base.ts';
import { save, type Draft, type Refusal } from './draft.ts';
import type { ReferenceDefinition } from './kinds/definition.ts';
import { kindDefinition } from './kinds/index.ts';
import { limits } from './limits.ts';
import { withChangedProps, withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import { detachedReferences, origin, referenceValue } from './references.ts';
import { lastChangeOf, writeKey } from './writes.ts';

type Values = Readonly<Record<string, unknown>>;

/** A reference that a transaction sets, or brings along with a new or restored object. */
interface Link {
  readonly object: Id;
  readonly reference: ReferenceDefinition;
  readonly value: unknown;
  readonly isSet: boolean;
}

/**
 * Finishes the references at the end of a transaction, when it is clear which objects there are.
 * Those to nothing are detached, and one that closes a circle does not apply.
 */
export function settleReferences(draft: Draft): Refusal | null {
  const links = linksOf(draft);
  const misfit = links.find((link) => !hasFittingTarget(draft, link));
  if (misfit !== undefined) return { reason: 'invalid', object: misfit.object };

  const written = new Map<Id, Values>();
  const write = (object: BoardObject, props: Values): void => {
    draft.objects.set(object.id, withProps(object, props));
    written.set(object.id, { ...written.get(object.id), ...props });
  };
  applyLinks(draft, links, write);
  const isThere = (id: Id): boolean => draft.objects.has(id);
  const lastKnown = (id: Id): BoardObject | undefined =>
    draft.objects.get(id) ?? draft.deleted.get(id);
  for (const object of [...concerned(draft, links)]) {
    const props = detachedReferences(object, isThere, lastKnown);
    if (props !== null) write(object, props);
  }
  for (const [id, props] of written) saveProps(draft, id, props);
  return null;
}

/** Writes the references of an object that is about to be deleted as they are. */
export function flushReferences(draft: Draft, id: Id): void {
  const props = draft.references.get(id);
  draft.references.delete(id);
  if (props !== undefined) saveProps(draft, id, props);
}

function saveProps(draft: Draft, id: Id, props: Values): void {
  const object = draft.objects.get(id);
  if (object === undefined) return;
  draft.objects.set(id, withChangedProps(object, props, draft.seq));
  save(draft, { op: 'set', object: id, props, previous: lastChangeOf(object) });
}

function linksOf({ objects, arrived, references }: Draft): Link[] {
  return [...new Set([...arrived, ...references.keys()])].flatMap((id) => {
    const object = objects.get(id);
    if (object === undefined) return [];
    const set = references.get(id) ?? {};
    return kindDefinition(object.kind).references.flatMap((reference): Link[] => {
      const isSet = Object.hasOwn(set, reference.property);
      if (!isSet && !arrived.has(id)) return [];
      const value = isSet ? set[reference.property] : referenceValue(object, reference);
      return [{ object: id, reference, value, isSet }];
    });
  });
}

function hasFittingTarget({ objects }: Draft, { object: id, reference, value }: Link): boolean {
  const target = objects.get(reference.targetOf(value) ?? '');
  const object = objects.get(id);
  if (target === undefined || object === undefined) return true;
  return isAccepted(reference, object, target);
}

export function isAccepted(
  reference: ReferenceDefinition,
  object: BoardObject,
  { kind }: BoardObject,
): boolean {
  return reference.accepts({ kind, abilities: kindDefinition(kind).abilities }, object.kind);
}

/** Objects that somebody else's change has kept from being deleted. */
function keptIn({ overruled }: Draft): ReadonlySet<Id> {
  return new Set(
    overruled.flatMap(({ object, props, field, cause }) =>
      props === undefined && field === undefined && cause === 'changed' ? [object] : [],
    ),
  );
}

/** What was to be deleted is still there, so nothing has to let go of it. */
function letsGoOf(
  kept: ReadonlySet<Id>,
  object: BoardObject,
  reference: ReferenceDefinition,
  value: unknown,
): boolean {
  const target = reference.targetOf(referenceValue(object, reference));
  return target !== null && kept.has(target) && reference.targetOf(value) !== target;
}

function applyLinks(
  draft: Draft,
  links: readonly Link[],
  write: (object: BoardObject, props: Values) => void,
): void {
  const kept = keptIn(draft);
  // One transaction may set them in any order, so those not decided yet do not count.
  const open = new Set(links.map(({ object, reference }) => writeKey(object, reference.property)));
  for (const { object: id, reference, value, isSet } of links) {
    const { property, acyclic } = reference;
    open.delete(writeKey(id, property));
    const object = draft.objects.get(id);
    if (object === undefined) continue;
    const isPossible = (each: unknown): boolean =>
      !acyclic || !leadsTo(draft, reference.targetOf(each), id, { property, open });

    if (isSet && letsGoOf(kept, object, reference, value)) {
      draft.overruled.push({ object: id, props: [property], cause: 'changed' });
      continue;
    }
    if (isPossible(value)) {
      if (isSet) write(object, { [property]: value });
      continue;
    }
    if (isSet) draft.overruled.push({ object: id, props: [property], cause: 'changed' });
    if (draft.arrived.has(id) || !isPossible(referenceValue(object, reference))) {
      write(object, { [property]: reference.detached(value, origin) });
    }
  }
}

/** The property to follow, and the references that are not decided yet. */
interface Path {
  readonly property: string;
  readonly open: ReadonlySet<string>;
}

/** Whether following the references leads to the object. Endless chains count as such. */
function leadsTo({ objects }: Draft, from: Id | null, to: Id, { property, open }: Path): boolean {
  let next = from;
  for (let steps = 0; next !== null; steps += 1) {
    if (next === to || steps > limits.holderLevels) return true;
    const object = open.has(writeKey(next, property)) ? undefined : objects.get(next);
    next = object === undefined ? null : targetAt(object, property);
  }
  return false;
}

function targetAt(object: BoardObject, property: string): Id | null {
  const reference = referenceOf(object, property);
  return reference === undefined ? null : reference.targetOf(referenceValue(object, reference));
}

/** Objects that may refer to something that is gone. */
function* concerned(draft: Draft, links: readonly Link[]): Generator<BoardObject> {
  const { objects, deleted } = draft;
  const linking = new Set(links.map(({ object }) => object));
  for (const id of linking) {
    const object = objects.get(id);
    if (object !== undefined) yield object;
  }
  if (deleted.size === 0) return;
  for (const object of objects.values()) if (!linking.has(object.id)) yield object;
}

function referenceOf({ kind }: BoardObject, property: string): ReferenceDefinition | undefined {
  return kindDefinition(kind).references.find((each) => each.property === property);
}

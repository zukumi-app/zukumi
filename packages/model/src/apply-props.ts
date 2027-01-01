import { hasTooManyEntries, isLockedSince, isUnchanged, namesOnlyKnown } from './apply-checks.ts';
import { authorOf, type OperationOf, type ServerContext } from './apply-context.ts';
import { existing } from './apply-entry.ts';
import { refusalOfNote } from './apply-existence.ts';
import { finishTexts, textsOf } from './apply-text.ts';
import type { Seq } from './base.ts';
import { convertObject } from './convert.ts';
import { save, type Draft, type Refusal } from './draft.ts';
import { parentReference } from './kinds/definition.ts';
import { isEntry, isObjectKind, kindDefinition } from './kinds/index.ts';
import { acceptsField, withChangedKind, withChangedProps } from './object-changes.ts';
import { isCellLooks } from './kinds/table-looks.ts';
import { isAllowedChange } from './known-names.ts';
import { passesLock } from './locking.ts';
import { mergedProps } from './merging-entries.ts';
import { valueOf, type BoardObject } from './objects.ts';
import { detachedReferences } from './references.ts';
import { isAccepted } from './settle-references.ts';
import { isSameValue } from './values.ts';
import {
  holdsTexts,
  kindProperty,
  lastChange,
  lastChangeOf,
  ownTextUntil,
  textProperty,
  textsWithin,
  type OwnWrites,
} from './writes.ts';

export function setProps(
  draft: Draft,
  operation: OperationOf<'set'>,
  context: ServerContext,
): Refusal | null {
  const { object: id } = operation;
  const object = draft.objects.get(id);
  if (object === undefined) {
    draft.overruled.push({ object: id, props: Object.keys(operation.props), cause: 'deleted' });
    return null;
  }
  draft.repeated.merge(object, operation.basis);
  if (draft.repeated.isExceeded) return { reason: 'limit_reached', object: id };
  const props = mergedProps(object, operation, operation.ifUnchangedSince);
  const isFitting = isAllowedChange(object, props);
  // The person may have seen another kind, which had these properties.
  if (!isFitting && object.retained === undefined) return { reason: 'invalid', object: id };
  if (!namesOnlyKnown(object, props, context)) return { reason: 'invalid', object: id };

  const { applied, linked, late } = sortedProps(draft, object, { ...operation, props }, isFitting);
  if (late.length > 0) {
    draft.overruled.push({ object: id, props: late.map(([name]) => name), cause: 'changed' });
  }
  if (linked.length > 0) {
    draft.references.set(id, { ...draft.references.get(id), ...Object.fromEntries(linked) });
  }
  if (applied.length > 0) {
    const changes = Object.fromEntries(applied);
    if ('order' in changes) draft.layered.add(id);
    return saveChanges(draft, object, changes);
  }
  return null;
}

/** Whether removing the entry would take along what somebody else has written in it since. */
function losesTexts(
  own: OwnWrites,
  object: BoardObject,
  entry: string,
  since: Readonly<Record<string, Seq>> = {},
): boolean {
  // One that is gone already has no texts left.
  if (valueOf(object, entry) === null) return false;
  return textsWithin(entry, Object.keys(object.texts))
    .map(textProperty)
    .some((text) => {
      const condition = since[text] ?? since[entry];
      if (condition === undefined) return false;
      return lastChange(object, text) > ownTextUntil(own, object.id, text, condition);
    });
}

/** Looks of cells apply also when they come late, as long as something is left besides those of others. */
function isInTime(
  own: OwnWrites,
  object: BoardObject,
  [name, value]: readonly [string, unknown],
  { ifUnchangedSince, basis = {} }: OperationOf<'set'>,
): boolean {
  if (isUnchanged(own, object, name, ifUnchangedSince?.[name])) return true;
  if (!isCellLooks(name) || !Object.hasOwn(basis, name)) return false;
  const current = valueOf(object, name) ?? null;
  // Without looks by now, the row itself may be gone.
  return current !== null && !isSameValue(value, current);
}

type NamedValues = [name: string, value: unknown][];

/** The values that apply now, those that wait as references for the end, and those that come too late. */
function sortedProps(
  draft: Draft,
  object: BoardObject,
  operation: OperationOf<'set'>,
  isFitting: boolean,
): Record<'applied' | 'linked' | 'late', NamedValues> {
  const { props, ifUnchangedSince } = operation;
  const references = new Set<string>(
    kindDefinition(object.kind).references.map(({ property }) => property),
  );
  const {
    applied = [],
    linked = [],
    late = [],
  } = Object.groupBy(Object.entries(props), ([name, value]) => {
    const isCurrent =
      (isFitting || isAllowedChange(object, { [name]: value })) &&
      isInTime(draft.own, object, [name, value], operation) &&
      (passesLock(object, name, props) ||
        !isLockedSince(draft.own, object, ifUnchangedSince?.[name])) &&
      !(value === null && losesTexts(draft.own, object, name, ifUnchangedSince));
    if (!isCurrent) return 'late';
    return references.has(name) ? 'linked' : 'applied';
  });
  return { applied, linked, late };
}

/** Entries that are removed take their texts along, those that come back get them again. */
function saveChanges(
  draft: Draft,
  object: BoardObject,
  changes: Readonly<Record<string, unknown>>,
): Refusal | null {
  const { id } = object;
  const previous = lastChangeOf(object);
  if (Object.keys(changes).some(isEntry)) {
    const refusal = finishTexts(draft, textsOf(draft, id));
    if (refusal !== null) return refusal;
  }
  const before = existing(draft.objects, id);
  const changed = withChangedProps(before, changes, draft.seq);
  if (hasTooManyEntries(changed)) return { reason: 'limit_reached', object: id };
  const hasLostTexts = changed.texts !== before.texts;
  for (const [field, text] of hasLostTexts ? Object.entries(before.texts) : []) {
    if (!Object.hasOwn(changed.texts, field)) draft.removedTexts.add(id, field, text);
  }

  // An entry that was there all along has nothing to get back, whatever else its texts once were.
  const returning = Object.entries(changes).flatMap(([name, value]) =>
    holdsTexts(name) && value !== null && (valueOf(before, name) ?? null) === null
      ? [name.slice(name.indexOf('/') + 1)]
      : [],
  );
  const removed = returning.length === 0 ? [] : draft.removedTexts.of(id, returning);
  const returned = [...removed].filter(
    ([field]) => !Object.hasOwn(changed.texts, field) && acceptsField(changed, field),
  );
  if (returned.length === 0) {
    draft.objects.set(id, changed);
    save(draft, { op: 'set', object: id, props: { ...changes }, previous });
    return null;
  }
  const texts = { ...changed.texts, ...Object.fromEntries(returned) };
  const complete: BoardObject = { ...changed, texts };
  for (const [field] of returned) draft.removedTexts.forget(id, field);
  draft.objects.set(id, complete);
  save(draft, { op: 'replace', object: complete, previous });
  return null;
}

export function changeKind(
  draft: Draft,
  { object: id, kind, ifUnchangedSince }: OperationOf<'convert'>,
  context: ServerContext,
): Refusal | null {
  const object = draft.objects.get(id);
  if (object === undefined) {
    draft.overruled.push({ object: id, props: [kindProperty], cause: 'deleted' });
    return null;
  }
  const converted = isObjectKind(kind) ? convertObject(object, kind, authorOf(context)) : null;
  if (converted === null) return { reason: 'invalid', object: id };
  const isLate =
    !isUnchanged(draft.own, object, kindProperty, ifUnchangedSince) ||
    isLockedSince(draft.own, object, ifUnchangedSince);
  if (converted === object || isLate) {
    draft.overruled.push({ object: id, props: [kindProperty], cause: 'changed' });
    return null;
  }
  // Otherwise converting would get a note from the pad of somebody else.
  const refusal = refusalOfNote(draft, converted, context, object);
  if (refusal !== null) return { reason: refusal, object: id };
  // The holder may only take objects of the kind it has been.
  const detached = detachedReferences(
    converted,
    (target) => {
      const holder = draft.objects.get(target);
      return holder === undefined || isAccepted(parentReference, converted, holder);
    },
    (target) => draft.objects.get(target),
  );
  const props = { ...converted.props, ...detached };
  const conversion = { kind: converted.kind, props, retained: { ...converted.retained } };
  draft.objects.set(id, withChangedKind(object, conversion, draft.seq));
  save(draft, { op: 'convert', object: id, ...conversion, previous: lastChangeOf(object) });
  return null;
}

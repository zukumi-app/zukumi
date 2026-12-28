import { hasTooManyEntries, isUnchanged, namesOnlyKnown } from './apply-checks.ts';
import { authorOf, type OperationOf, type ServerContext } from './apply-context.ts';
import { existing } from './apply-entry.ts';
import { refusalByPad } from './apply-existence.ts';
import { finishTexts, textsOf } from './apply-text.ts';
import type { Seq } from './base.ts';
import { convertObject } from './convert.ts';
import { save, type Draft, type Refusal } from './draft.ts';
import { parentReference } from './kinds/definition.ts';
import { isEntry, isObjectKind, kindDefinition } from './kinds/index.ts';
import { acceptsField, withChangedKind, withChangedProps } from './object-changes.ts';
import { isAllowedChange } from './known-names.ts';
import { valueOf, type BoardObject } from './objects.ts';
import { detachedReferences } from './references.ts';
import { isAccepted } from './settle-references.ts';
import { kindProperty, lastChangeOf, textProperty, textsWithin, type OwnWrites } from './writes.ts';

export function setProps(
  draft: Draft,
  operation: OperationOf<'set'>,
  context: ServerContext,
): Refusal | null {
  const { object: id, props } = operation;
  const object = draft.objects.get(id);
  if (object === undefined) {
    draft.overruled.push({ object: id, props: Object.keys(props), cause: 'deleted' });
    return null;
  }
  const isFitting = isAllowedChange(object, props);
  // The person may have seen another kind, which had these properties.
  if (!isFitting && object.retained === undefined) return { reason: 'invalid', object: id };
  if (!namesOnlyKnown(object, props, context)) return { reason: 'invalid', object: id };

  const { applied, linked, late } = sortedProps(draft, object, operation, isFitting);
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
  if (!isEntry(entry)) return false;
  return textsWithin(entry, Object.keys(object.texts))
    .map(textProperty)
    .some((text) => !isUnchanged(own, object, text, since[text] ?? since[entry]));
}

type NamedValues = [name: string, value: unknown][];

/** The values that apply now, those that wait as references for the end, and those that come too late. */
function sortedProps(
  draft: Draft,
  object: BoardObject,
  { props, ifUnchangedSince }: OperationOf<'set'>,
  isFitting: boolean,
): Record<'applied' | 'linked' | 'late', NamedValues> {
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
      isUnchanged(draft.own, object, name, ifUnchangedSince?.[name]) &&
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
    isEntry(name) && value !== null && (valueOf(before, name) ?? null) === null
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
  if (converted === object || !isUnchanged(draft.own, object, kindProperty, ifUnchangedSince)) {
    draft.overruled.push({ object: id, props: [kindProperty], cause: 'changed' });
    return null;
  }
  // Otherwise converting there and back would get around the limit of a pad.
  const refusal = refusalByPad(draft, converted, context);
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

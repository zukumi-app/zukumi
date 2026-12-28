import { hasTooManyEntries, namesOnlyKnown } from './apply-checks.ts';
import { authorOf, type OperationOf, type ServerContext } from './apply-context.ts';
import { existing } from './apply-entry.ts';
import { finishTexts, textsOf } from './apply-text.ts';
import type { Id } from './base.ts';
import { save, type Draft, type Refusal } from './draft.ts';
import { mayDelete, newObject, withChangedSeq } from './object-changes.ts';
import { propsOf, type BoardObject } from './objects.ts';
import { keyFor, takenKey, takingRefusal } from './pads.ts';
import { flushReferences } from './settle-references.ts';
import { hasOnlyOwnChanges, restoration } from './writes.ts';

export function createObject(
  draft: Draft,
  operation: OperationOf<'create'>,
  context: ServerContext,
): Refusal | null {
  const { deleted } = context;
  const { object: id } = operation;
  if (draft.objects.has(id) || draft.deleted.has(id) || deleted.has(id)) {
    return { reason: 'id_taken', object: id };
  }
  const object = newObject(operation, authorOf(context), draft.seq);
  if (object === null || !namesOnlyKnown(object, propsOf(object), context)) {
    return { reason: 'invalid', object: id };
  }
  if (hasTooManyEntries(object)) return { reason: 'limit_reached', object: id };
  if (isSecondFigure(draft, object)) {
    draft.overruled.push({ object: id, cause: 'changed' });
    return null;
  }
  const refusal = refusalByPad(draft, object, context);
  if (refusal !== null) return { reason: refusal, object: id };
  arrive(draft, context.isUnnamed === true ? withoutPad(object) : object);
  return null;
}

/** The pad could belong to somebody in all but name, so it says as much as an author. */
function withoutPad(object: BoardObject): BoardObject {
  return object.kind === 'note' ? { ...object, props: { ...object.props, pad: null } } : object;
}

/**
 * Whether a pad keeps its writer from having one more note. A pad that is gone does not count. Without
 * authors nobody can count, and personal pads stay closed.
 */
export function refusalByPad(
  { objects }: Draft,
  note: BoardObject,
  { actor, isUnnamed = false }: Pick<ServerContext, 'actor' | 'isUnnamed'>,
): Refusal['reason'] | null {
  if (note.kind !== 'note' || note.props.pad === null) return null;
  const pad = objects.get(note.props.pad);
  if (pad?.kind !== 'pad') return null;
  if (isUnnamed) return pad.props.assignee === null ? null : 'locked_by_round';
  const person = note.props.author ?? actor;
  return takingRefusal(pad, person, () => objects.count(takenKey, keyFor(pad.id, person)));
}

/** Everybody has at most one figure on a board. Two browsers may create it at the same time. */
function isSecondFigure({ objects }: Draft, { kind, props }: BoardObject): boolean {
  return kind === 'person_figure' && objects.count(personShown, props.person) > 0;
}

const personShown = ({ kind, props }: BoardObject): Id | null =>
  kind === 'person_figure' ? props.person : null;

function arrive(draft: Draft, object: BoardObject): void {
  draft.objects.set(object.id, object);
  draft.arrived.add(object.id);
  draft.layered.add(object.id);
  save(draft, { op: 'create', object });
}

export function deleteObject(draft: Draft, operation: OperationOf<'delete'>): Refusal | null {
  const { object: id, ifUnchangedSince } = operation;
  const object = draft.objects.get(id);
  if (object === undefined) {
    draft.overruled.push({ object: id, cause: 'deleted' });
    return null;
  }
  if (ifUnchangedSince !== undefined && !hasOnlyOwnChanges(draft.own, object, ifUnchangedSince)) {
    draft.overruled.push({ object: id, cause: 'changed' });
    return null;
  }
  const refusal = finishTexts(draft, textsOf(draft, id));
  if (refusal !== null) return refusal;
  if (!mayDelete(existing(draft.objects, id), operation)) {
    draft.overruled.push({ object: id, cause: 'changed' });
    return null;
  }
  flushReferences(draft, id);
  draft.deleted.set(id, existing(draft.objects, id));
  draft.objects.delete(id);
  save(draft, { op: 'delete', object: id });
  return null;
}

export function restoreObject(
  draft: Draft,
  { object: id }: OperationOf<'restore'>,
  { actor, deleted }: ServerContext,
): Refusal | null {
  if (draft.objects.has(id)) {
    draft.overruled.push({ object: id, cause: 'changed' });
    return null;
  }
  const last = draft.deleted.get(id) ?? deleted.get(id);
  if (last === undefined) {
    draft.overruled.push({ object: id, cause: 'deleted' });
    return null;
  }
  if (isSecondFigure(draft, last)) {
    draft.overruled.push({ object: id, cause: 'changed' });
    return null;
  }
  // Otherwise deleting and restoring would get around the limit of a pad.
  const refusal = refusalByPad(draft, last, { actor });
  if (refusal !== null) return { reason: refusal, object: id };
  const object = withChangedSeq(last, [restoration], draft.seq);
  draft.deleted.delete(id);
  arrive(draft, object);
  return null;
}

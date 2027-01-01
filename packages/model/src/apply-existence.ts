import { hasTooManyEntries, namesOnlyKnown } from './apply-checks.ts';
import { authorOf, type OperationOf, type ServerContext } from './apply-context.ts';
import { existing } from './apply-entry.ts';
import { finishTexts, textsOf } from './apply-text.ts';
import { withoutAssignees } from './assignable.ts';
import type { Id, Seq } from './base.ts';
import { save, type Draft, type Refusal } from './draft.ts';
import { mayDelete, newObject, withChangedSeq } from './object-changes.ts';
import { propsOf, type BoardObject } from './objects.ts';
import { mayTakeFrom } from './pads.ts';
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
  const object = objectToAdd(operation, context, draft.seq);
  if (object === null || !namesOnlyKnown(object, propsOf(object), context)) {
    return { reason: 'invalid', object: id };
  }
  if (hasTooManyEntries(object)) return { reason: 'limit_reached', object: id };
  if (isFigureOfStranger(draft, object, context)) {
    draft.overruled.push({ object: id, cause: 'changed' });
    return null;
  }
  const refusal = refusalOfNote(draft, object, context);
  if (refusal !== null) return { reason: refusal, object: id };
  arrive(draft, context.isUnnamed === true ? withoutPad(object) : object);
  return null;
}

/** Without people who have no access: a copy from another board can name some. */
function objectToAdd(
  operation: OperationOf<'create'>,
  context: ServerContext,
  seq: Seq,
): BoardObject | null {
  const object = newObject(operation, authorOf(context), seq);
  return object === null
    ? null
    : withoutAssignees(object, (person) => !context.accounts.has(person));
}

/** The pad could belong to somebody in all but name, so it says as much as an author. */
function withoutPad(object: BoardObject): BoardObject {
  return object.kind === 'note' ? { ...object, props: { ...object.props, pad: null } } : object;
}

/**
 * Whether the object may become this note. To be asked wherever a name is given, because the last
 * version of an object does not show everything the entry keeps.
 */
export function refusalOfNote(
  draft: Draft,
  note: BoardObject,
  context: ServerContext,
  before?: BoardObject,
): Refusal['reason'] | null {
  if (context.refusesNames === true && isNamedNewly(note, before)) return 'locked_by_round';
  return refusalByPad(draft, note, context);
}

/** One that was a note before gets back the name it had. */
function isNamedNewly(note: BoardObject, before?: BoardObject): boolean {
  if (note.kind !== 'note' || note.props.author === null) return false;
  return note.props.author !== before?.retained?.['author'];
}

/**
 * Whether a pad keeps its writer from having the note. A pad that is gone keeps nobody from it. Without
 * authors personal pads stay closed.
 */
function refusalByPad(
  { objects }: Draft,
  note: BoardObject,
  { actor, isUnnamed = false }: Pick<ServerContext, 'actor' | 'isUnnamed'>,
): Refusal['reason'] | null {
  if (note.kind !== 'note' || note.props.pad === null) return null;
  const pad = objects.get(note.props.pad);
  if (pad?.kind !== 'pad') return null;
  if (isUnnamed) return pad.props.assignee === null ? null : 'locked_by_round';
  const person = note.props.author ?? actor;
  return mayTakeFrom(pad, person) ? null : 'forbidden';
}

/**
 * Somebody without access gets no figure, and what comes along with it still arrives. Whoever has left
 * can be copied for as long as a figure of them is there.
 */
function isFigureOfStranger(
  { objects }: Draft,
  { kind, props }: BoardObject,
  { accounts }: ServerContext,
): boolean {
  if (kind !== 'person_figure' || accounts.has(props.person)) return false;
  return objects.count(personShown, props.person) === 0;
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
  { object: id, ifUnchangedSince = Infinity }: OperationOf<'restore'>,
  { actor, deleted, deletedSeqs }: ServerContext,
): Refusal | null {
  if (draft.objects.has(id)) {
    draft.overruled.push({ object: id, cause: 'changed' });
    return null;
  }
  const last = draft.deleted.get(id) ?? deleted.get(id);
  // Somebody may have brought it back and deleted it once more.
  const isDeletedSince = (deletedSeqs?.get(id) ?? 0) > ifUnchangedSince;
  if (last === undefined || isDeletedSince) {
    draft.overruled.push({ object: id, cause: 'deleted' });
    return null;
  }
  // Otherwise restoring would get a note from the pad of somebody else.
  const refusal = refusalByPad(draft, last, { actor });
  if (refusal !== null) return { reason: refusal, object: id };
  const object = withChangedSeq(last, [restoration], draft.seq);
  draft.deleted.delete(id);
  arrive(draft, object);
  return null;
}

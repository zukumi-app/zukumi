import { arrangedOrders } from './arrange.ts';
import { entryFieldPattern, type Id, type Seq } from './base.ts';
import { convertObject } from './convert.ts';
import {
  noteOwnWrites,
  save,
  type ChangingText,
  type Draft,
  type Refusal,
  type TextMerger,
} from './draft.ts';
import { parentReference } from './kinds/definition.ts';
import { hasProperty, isEntry, kindDefinition } from './kinds/index.ts';
import { limits } from './limits.ts';
import {
  acceptsField,
  hasKnownNames,
  isAllowedChange,
  mayDelete,
  newObject,
  textOf,
  withArrangedLayer,
  withChangedKind,
  withChangedProps,
  withChangedSeq,
  withChangedText,
  withText,
} from './object-changes.ts';
import { ObjectDraft } from './object-map.ts';
import { propsOf, type BoardObject, type BoardState } from './objects.ts';
import {
  objectIdOf,
  type AcceptedResult,
  type Entry,
  type Operation,
  type Overruled,
  type RejectedResult,
  type Transaction,
} from './operations.ts';
import { detachedReferences } from './references.ts';
import { flushReferences, isAccepted, settleReferences } from './settle-references.ts';
import { keyFor, takenKey, takingRefusal } from './pads.ts';
import { RemovedTexts } from './removed-texts.ts';
import { type TextField } from './rich-text.ts';
import { can, type Right } from './rights.ts';
import { protectionRule } from './rules/protection.ts';
import { type TransactionRule } from './rules/rule.ts';
import { keepVeiledFrames } from './rules/veiled.ts';
import {
  hasOnlyOwnChanges,
  kindProperty,
  lastChange,
  lastChangeOf,
  lastOwnWrite,
  restoration,
  textProperty,
  writeKey,
  type OwnWrites,
} from './writes.ts';

export { type TextMerger, type TextRefusal, type OpenText } from './draft.ts';

type OperationOf<Name extends Operation['op']> = Extract<Operation, { op: Name }>;

export interface ServerContext {
  right: Right;
  actor: Id;
  text: TextMerger;
  /** Deleted objects, at least those the transaction wants to create or bring back. */
  deleted: ReadonlyMap<Id, BoardObject>;
  /** Own writes of the message. One map per message, raised by every accepted transaction. */
  chain: Map<string, Seq>;
  /** Images of this board, at least those the message names. */
  media: ReadonlySet<Id>;
  /** Accounts with access to this board, at least those the message names. */
  accounts: ReadonlySet<Id>;
  /** Texts of removed entries by `<object>/<field>`, at least those of the objects it names. */
  removedTexts: ReadonlyMap<string, TextField>;
  /** Besides those that always apply. */
  rules: readonly TransactionRule[];
  /** New notes keep nothing about who has written them. */
  isUnnamed?: boolean;
  /** Objects the board may have at most. */
  objectLimit: number;
}

export type AppliedTransaction =
  | {
      state: BoardState;
      entry: Entry;
      result: AcceptedResult;
      /** Last version of the objects this transaction has deleted. */
      deleted: readonly BoardObject[];
      /** Texts of entries it has removed. The context needs them to bring the entries back. */
      removedTexts: ReadonlyMap<string, TextField>;
    }
  | { result: RejectedResult };

/** Applies a transaction as the server does: all of it, or nothing with a reason. */
export function applyTransaction(
  state: BoardState,
  transaction: Transaction,
  context: ServerContext,
): AppliedTransaction {
  const reject = (refusal: Refusal): AppliedTransaction => ({
    result: { transaction: transaction.id, status: 'rejected', ...refusal },
  });
  const forbidden = checkTransaction(transaction, context);
  if (forbidden !== null) return reject(forbidden);

  const added = new Map<string, Seq>();
  const draft: Draft = {
    seq: state.seq + 1,
    objects: new ObjectDraft(state.objects),
    deleted: new Map(),
    operations: [],
    overruled: [],
    merger: context.text.begin(),
    arrived: new Set(),
    references: new Map(),
    removedTexts: new RemovedTexts(context.removedTexts),
    layered: new Set(),
    texts: new Map(),
    own: { get: (key) => added.get(key) ?? context.chain.get(key) },
    added,
  };
  const isLeftOut = transaction.onlyIf?.some((id) => !state.objects.has(id)) === true;
  const refusal = isLeftOut ? null : fillDraft(draft, transaction, context);
  if (refusal !== null) return reject(refusal);
  if (isLeftOut) draft.overruled.push(...transaction.operations.map(wholeOf));

  const { seq, objects, operations, overruled } = draft;
  const entry: Entry = { seq, transaction: transaction.id, operations };
  for (const [key, number] of added) context.chain.set(key, number);
  return {
    state: { epoch: state.epoch, seq, objects: objects.finish() },
    entry,
    result: acceptedResult(entry, overruled),
    deleted: [...draft.deleted.values()],
    removedTexts: draft.removedTexts.added,
  };
}

/** Everything the operation wanted, because an object it builds on is gone. */
function wholeOf(operation: Operation): Overruled {
  const { object } = operation;
  switch (operation.op) {
    case 'set':
      return { object, props: Object.keys(operation.props), cause: 'deleted' };
    case 'text':
      return { object, field: operation.field, cause: 'deleted' };
    case 'convert':
      return { object, props: [kindProperty], cause: 'deleted' };
    case 'create':
    case 'delete':
    case 'restore':
      return { object, cause: 'deleted' };
  }
}

/** The answer to a saved transaction. A repeated one gets the same answer as the first. */
export function acceptedResult(entry: Entry, overruled: Overruled[]): AcceptedResult {
  const { seq, transaction, operations } = entry;
  const previous = operations.flatMap((operation): [Id, Seq][] =>
    // An object the transaction itself has created or changed before has no older change.
    'previous' in operation && operation.previous < seq
      ? [[objectIdOf(operation), operation.previous]]
      : [],
  );
  return {
    transaction,
    status: 'accepted',
    seq,
    overruled,
    previous: Object.fromEntries(previous),
  };
}

function checkTransaction(transaction: Transaction, context: ServerContext): Refusal | null {
  if (!can(context.right, 'edit_objects')) return { reason: 'forbidden' };
  if (transaction.operations.length > limits.operationsPerTransaction) {
    return { reason: 'limit_reached' };
  }
  const textUpdates = transaction.operations.filter(({ op }) => op === 'text').length;
  return textUpdates > limits.textUpdatesPerTransaction ? { reason: 'limit_reached' } : null;
}

function fillDraft(draft: Draft, transaction: Transaction, context: ServerContext): Refusal | null {
  const sizeBefore = draft.objects.size;
  for (const operation of transaction.operations) {
    const refusal = applyOperation(draft, operation, context);
    if (refusal !== null) return refusal;
  }
  const refusal = settleReferences(draft) ?? finishTexts(draft, [...draft.texts.values()]);
  if (refusal !== null) return refusal;
  arrangeLayers(draft);
  const { size } = draft.objects;
  // A board that is full or was given a lower limit can still be changed and emptied.
  if (size > sizeBefore && size > context.objectLimit) return { reason: 'limit_reached' };
  return checkRules(draft, context);
}

function applyOperation(
  draft: Draft,
  operation: Operation,
  context: ServerContext,
): Refusal | null {
  if (!hasKnownNames(operation)) return { reason: 'invalid', object: operation.object };
  switch (operation.op) {
    case 'create':
      return createObject(draft, operation, context);
    case 'set':
      return setProps(draft, operation, context);
    case 'delete':
      return deleteObject(draft, operation);
    case 'restore':
      return restoreObject(draft, operation, context);
    case 'text':
      return changeText(draft, operation);
    case 'convert':
      return changeKind(draft, operation, context);
  }
}

/** Rules see the result, so they only ever judge valid contents. */
function checkRules({ objects, operations }: Draft, context: ServerContext): Refusal | null {
  const rules = [keepVeiledFrames, protectionRule(context.right), ...context.rules];
  const changed = new Set(
    operations.filter(({ op }) => op !== 'arrange').map((operation) => objectIdOf(operation)),
  );
  const get = objects.get.bind(objects);
  for (const { id, before, after } of objects.differences()) {
    const effect = { object: id, before, after, isOnlyArranged: !changed.has(id), get };
    for (const rule of rules) {
      const reason = rule(effect);
      if (reason !== null) return { reason, object: id };
    }
  }
  return null;
}

function createObject(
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
  return takingRefusal(pad, person, () => objects.count(takenKey, keyFor(pad.id, person)));
}

function authorOf({ actor, isUnnamed = false }: ServerContext): Id | null {
  return isUnnamed ? null : actor;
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

function setProps(
  draft: Draft,
  { object: id, props, ifUnchangedSince }: OperationOf<'set'>,
  context: ServerContext,
): Refusal | null {
  const object = draft.objects.get(id);
  if (object === undefined) {
    draft.overruled.push({ object: id, props: Object.keys(props), cause: 'deleted' });
    return null;
  }
  const isFitting = isAllowedChange(object, props);
  // The person may have seen another kind, which had these properties.
  if (!isFitting && object.retained === undefined) return { reason: 'invalid', object: id };
  if (!namesOnlyKnown(object, props, context)) return { reason: 'invalid', object: id };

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
      isUnchanged(draft.own, object, name, ifUnchangedSince?.[name]);
    if (!isCurrent) return 'late';
    return references.has(name) ? 'linked' : 'applied';
  });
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

  const returning = Object.entries(changes).flatMap(([name, value]) =>
    isEntry(name) && value !== null ? [name.slice(name.indexOf('/') + 1)] : [],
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

function hasTooManyEntries(object: BoardObject): boolean {
  const props = propsOf(object);
  return Object.entries(kindDefinition(object.kind).collections).some(([collection, { most }]) => {
    const names = Object.keys(props).filter((name) => name.startsWith(`${collection}/`));
    const count = names.filter((name) => props[name] !== null).length;
    return count > most || names.length > limits.collectionEntries;
  });
}

/** Images and accounts live outside of the document, so only the server knows them. */
function namesOnlyKnown(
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

function changeKind(
  draft: Draft,
  { object: id, kind, ifUnchangedSince }: OperationOf<'convert'>,
  context: ServerContext,
): Refusal | null {
  const object = draft.objects.get(id);
  if (object === undefined) {
    draft.overruled.push({ object: id, props: [kindProperty], cause: 'deleted' });
    return null;
  }
  const converted = convertObject(object, kind, authorOf(context));
  if (converted === null) return { reason: 'invalid', object: id };
  if (converted === object || !isUnchanged(draft.own, object, kindProperty, ifUnchangedSince)) {
    draft.overruled.push({ object: id, props: [kindProperty], cause: 'changed' });
    return null;
  }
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
  const conversion = { kind, props, retained: { ...converted.retained } };
  draft.objects.set(id, withChangedKind(object, conversion, draft.seq));
  save(draft, { op: 'convert', object: id, ...conversion, previous: lastChangeOf(object) });
  return null;
}

function deleteObject(draft: Draft, operation: OperationOf<'delete'>): Refusal | null {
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

function restoreObject(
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

function changeText(
  draft: Draft,
  { object: id, field, generation, update }: OperationOf<'text'>,
): Refusal | null {
  const object = draft.objects.get(id);
  if (object === undefined) {
    draft.overruled.push({ object: id, field, cause: 'deleted' });
    return null;
  }
  const current = textOf(object, field);
  if (current === undefined) {
    // Someone else may have removed the entry or converted the object.
    if (object.retained === undefined && !entryFieldPattern.test(field)) {
      return { reason: 'invalid', object: id, field };
    }
    draft.overruled.push({ object: id, field, cause: 'deleted' });
    return null;
  }
  if (current.generation !== generation) {
    draft.overruled.push({ object: id, field, cause: 'text_replaced' });
    return null;
  }
  const property = textProperty(field);
  const reason = changingText(draft, object, field, current).text.add(update);
  if (reason !== null) return { reason, object: id, field };
  draft.objects.set(id, withChangedSeq(object, [property], draft.seq));
  return null;
}

/** Opens a text once per transaction, however many updates it gets. */
function changingText(
  draft: Draft,
  object: BoardObject,
  field: string,
  current: TextField,
): ChangingText {
  const key = writeKey(object.id, textProperty(field));
  const known = draft.texts.get(key);
  if (known !== undefined) return known;
  const operation: ChangingText['operation'] = {
    op: 'text',
    object: object.id,
    field,
    generation: current.generation,
    update: '',
    content: current.content,
    previous: lastChangeOf(object),
  };
  save(draft, operation);
  const changing = { text: draft.merger.open(current), operation };
  draft.texts.set(key, changing);
  return changing;
}

/** Texts of one object that are being changed. */
function textsOf(draft: Draft, id: Id): ChangingText[] {
  return [...draft.texts.values()].filter(({ operation }) => operation.object === id);
}

function finishTexts(draft: Draft, texts: readonly ChangingText[]): Refusal | null {
  for (const { text, operation } of texts) {
    const { object: id, field } = operation;
    const merged = text.finish();
    if (!merged.ok) return { reason: merged.reason, object: id, field };
    draft.objects.set(id, withText(existing(draft.objects, id), field, merged.field));
    operation.update = merged.update;
    operation.content = merged.field.content;
    draft.texts.delete(writeKey(id, textProperty(field)));
  }
  return null;
}

/** Makes room between layers that have become too close. */
function arrangeLayers(draft: Draft): void {
  if (draft.layered.size === 0) return;
  for (const [id, order] of arrangedOrders([...draft.objects.values()], draft.layered)) {
    draft.objects.set(id, withArrangedLayer(existing(draft.objects, id), order, draft.seq));
    save(draft, { op: 'arrange', object: id, order });
  }
}

/** Without a condition every write applies. Earlier own writes never stand in the way. */
function isUnchanged(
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

/**
 * Raises the own writes of a message by those of a saved transaction. The server calls it for a
 * repeated transaction, so that later ones of the message are not overruled by their own predecessor.
 */
export function extendChain(chain: Map<string, Seq>, entry: Entry): void {
  for (const operation of entry.operations) noteOwnWrites(chain, operation, entry.seq);
}

/** Applies the next saved entry. Without Yjs, text updates collect in the tail of the field. */
export function applyEntry(state: BoardState, entry: Entry): BoardState {
  if (entry.seq !== state.seq + 1) throw new Error('The entry does not follow the state');
  const objects = new ObjectDraft(state.objects);
  applyEntryTo(objects, entry);
  return { epoch: state.epoch, seq: entry.seq, objects: objects.finish() };
}

interface EditableObjects {
  get(id: Id): BoardObject | undefined;
  set(id: Id, object: BoardObject): void;
  delete(id: Id): void;
}

/** Changes the given objects instead of making a new version. */
export function applyEntryTo(objects: EditableObjects, entry: Entry): void {
  for (const operation of entry.operations) {
    switch (operation.op) {
      case 'create':
        objects.set(operation.object.id, operation.object);
        break;
      case 'delete':
        objects.delete(operation.object);
        break;
      case 'set': {
        const object = existing(objects, operation.object);
        objects.set(object.id, withChangedProps(object, operation.props, entry.seq));
        break;
      }
      case 'text': {
        const object = existing(objects, operation.object);
        const { field, content, update } = operation;
        const text = textOf(object, field);
        if (text === undefined) throw new Error('The entry names an unknown text field');
        const next = { ...text, content, tail: [...(text.tail ?? []), update] };
        objects.set(object.id, withChangedText(object, field, next, entry.seq));
        break;
      }
      case 'convert': {
        const object = existing(objects, operation.object);
        objects.set(object.id, withChangedKind(object, operation, entry.seq));
        break;
      }
      case 'replace':
        objects.set(operation.object.id, operation.object);
        break;
      case 'arrange': {
        const object = existing(objects, operation.object);
        objects.set(object.id, withArrangedLayer(object, operation.order, entry.seq));
        break;
      }
    }
  }
}

function existing(objects: Pick<EditableObjects, 'get'>, id: Id): BoardObject {
  const object = objects.get(id);
  if (object === undefined) throw new Error('The entry names an object that does not exist');
  return object;
}

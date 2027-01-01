import type { ServerContext } from './apply-context.ts';
import { createObject, deleteObject, restoreObject } from './apply-existence.ts';
import { arrangeLayers } from './apply-layers.ts';
import { changeKind, setProps } from './apply-props.ts';
import { keptObjects } from './apply-kept.ts';
import { changeText, finishTexts } from './apply-text.ts';
import type { Id, Seq } from './base.ts';
import type { Draft, Refusal } from './draft.ts';
import { limits } from './limits.ts';
import { hasKnownNames } from './known-names.ts';
import { ObjectDraft } from './object-map.ts';
import type { BoardObject, BoardState } from './objects.ts';
import {
  objectIdOf,
  type AcceptedResult,
  type Entry,
  type Overruled,
  type RejectedResult,
  type SentOperation,
  type SentTransaction,
} from './operations.ts';
import { RemovedTexts } from './removed-texts.ts';
import { RepeatedWork } from './repeated-work.ts';
import type { TextField } from './rich-text.ts';
import { can } from './rights.ts';
import { protectionRule } from './rules/protection.ts';
import { keepVeiledFrames } from './rules/veiled.ts';
import { settleReferences } from './settle-references.ts';
import { hasOnlyOwnChanges, kindProperty } from './writes.ts';

export { extendChain } from './apply-chain.ts';
export { type ServerContext } from './apply-context.ts';
export { applyEntry, applyEntryTo } from './apply-entry.ts';
export { type TextMerger, type TextRefusal, type OpenText } from './draft.ts';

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
  transaction: SentTransaction,
  context: ServerContext,
): AppliedTransaction {
  const reject = (reason: Refusal): AppliedTransaction => ({
    result: { transaction: transaction.id, status: 'rejected', ...reason },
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
    repeated: new RepeatedWork(),
    arrived: new Set(),
    references: new Map(),
    removedTexts: new RemovedTexts(context.removedTexts),
    layered: new Set(),
    texts: new Map(),
    own: { get: (key) => added.get(key) ?? context.chain.get(key) },
    added,
  };
  const obstacle = obstacleFor(transaction, state, draft.own);
  const refusal = obstacle === null ? fillDraft(draft, transaction, context) : null;
  if (refusal !== null) return reject(refusal);
  if (obstacle !== null) {
    draft.overruled.push(...transaction.operations.map((each) => wholeOf(each, obstacle)));
  }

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

/** Why nothing of the transaction counts: an object it builds on is gone, or not as it was. */
function obstacleFor(
  { onlyIf = [], operations }: SentTransaction,
  { objects }: BoardState,
  own: Draft['own'],
): 'deleted' | 'changed' | null {
  if (onlyIf.some((id) => !objects.has(id))) return 'deleted';
  // What takes the place of an object may not appear beside it.
  const isKept = operations.some((operation) => {
    if (operation.op !== 'delete' || !onlyIf.includes(operation.object)) return false;
    const object = objects.get(operation.object);
    const { ifUnchangedSince: since } = operation;
    return object !== undefined && since !== undefined && !hasOnlyOwnChanges(own, object, since);
  });
  return isKept ? 'changed' : null;
}

/** Everything the operation wanted. */
function wholeOf(operation: SentOperation, cause: 'deleted' | 'changed'): Overruled {
  const { object } = operation;
  switch (operation.op) {
    case 'set':
      return { object, props: Object.keys(operation.props), cause };
    case 'text':
      return { object, field: operation.field, cause };
    case 'convert':
      return { object, props: [kindProperty], cause };
    case 'create':
    case 'delete':
    case 'restore':
      return { object, cause };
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

function checkTransaction(transaction: SentTransaction, context: ServerContext): Refusal | null {
  if (!can(context.right, 'edit_objects')) return { reason: 'forbidden' };
  if (transaction.operations.length > limits.operationsPerTransaction) {
    return { reason: 'limit_reached' };
  }
  const textUpdates = transaction.operations.filter(({ op }) => op === 'text').length;
  return textUpdates > limits.textUpdatesPerTransaction ? { reason: 'limit_reached' } : null;
}

function fillDraft(
  draft: Draft,
  transaction: SentTransaction,
  context: ServerContext,
): Refusal | null {
  const sizeBefore = draft.objects.size;
  const kept = keptObjects(draft, transaction, context);
  for (const operation of transaction.operations) {
    if (operation.op === 'delete' && kept.has(operation.object)) {
      draft.overruled.push(wholeOf(operation, 'changed'));
      continue;
    }
    const failed = applyCounted(draft, operation, context);
    if (failed !== null) return failed;
  }
  const refusal = settleReferences(draft) ?? finishTexts(draft, [...draft.texts.values()]);
  if (refusal !== null) return refusal;
  arrangeLayers(draft);
  const { size } = draft.objects;
  // A board that is full or was given a lower limit can still be changed and emptied.
  if (size > sizeBefore && size > context.objectLimit) return { reason: 'limit_reached' };
  return checkRules(draft, context);
}

/** Stops as soon as the transaction has gone through the same objects too often. */
function applyCounted(
  draft: Draft,
  operation: SentOperation,
  context: ServerContext,
): Refusal | null {
  const { object: id } = operation;
  const object = draft.objects.get(id) ?? draft.deleted.get(id) ?? context.deleted.get(id);
  if (object !== undefined) draft.repeated.change(object);
  const refusal = applyOperation(draft, operation, context);
  if (refusal !== null) return refusal;
  return draft.repeated.isExceeded ? { reason: 'limit_reached', object: id } : null;
}

function applyOperation(
  draft: Draft,
  operation: SentOperation,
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

import { z } from 'zod';
import { idSchema, type Id } from './base.ts';
import type { QueuedTransaction } from './client/queue.ts';
import { valueOf } from './history-step.ts';
import { isEntry } from './kinds/index.ts';
import { isCellLooks } from './kinds/table-looks.ts';
import { entryOnto, looksOnto } from './merging-entries.ts';
import type { BoardObject } from './objects.ts';
import type {
  HistoryOperation,
  SentOperation,
  SentTransaction,
  TransactionResult,
} from './operations.ts';
import { isSameValue } from './values.ts';
import { ownUntil, writeKey } from './writes.ts';

/**
 * The confirmed values of the properties a change sets, right before it, by object and property.
 * Undefined stands for what undo must not touch: a value of somebody else that nobody here has seen,
 * or one that was never replaced.
 */
export type ValuesBefore = ReadonlyMap<string, unknown>;

/** What of a step has no result yet. Until then, others can still change what it builds on. */
export const unsavedSchema = z.object({
  transactions: z.array(idSchema),
  /** Properties whose earlier value is certain. Later parts of the step build on the own one. */
  compared: z.array(z.string()),
});
export type Unsaved = z.infer<typeof unsavedSchema>;

/** What undo or redo takes along of a step that has no result yet. */
export const pendingStepSchema = unsavedSchema.extend({ isRepeating: z.boolean() });
export type PendingStep = z.infer<typeof pendingStepSchema>;

type GetObject = (id: Id) => BoardObject | undefined;
type SetOperation = Extract<SentOperation, { op: 'set' }>;

export function valuesBefore(operations: readonly SentOperation[], get: GetObject): ValuesBefore {
  return new Map(
    operations.filter(isSet).flatMap(({ object: id, props }): [string, unknown][] => {
      const object = get(id);
      if (object === undefined) return [];
      return Object.keys(props).map((name) => [writeKey(id, name), valueOf(object, name)]);
    }),
  );
}

/** For a change whose arrival was not seen: all the numbers tell is whether others came between. */
export function unseenValues(
  { transaction, base, own }: Pick<QueuedTransaction, 'transaction' | 'base' | 'own'>,
  result: TransactionResult,
): ValuesBefore {
  if (result.status === 'rejected') return new Map();
  const writes = new Map(Object.entries(own));
  const isForeign = (id: Id): boolean =>
    (result.previous[id] ?? 0) > (ownUntil(writes, id, base.seq) ?? base.seq);
  return new Map(
    transaction.operations
      .filter(isSet)
      .filter(({ object }) => isForeign(object))
      .flatMap(keysOf)
      .map((key) => [key, undefined]),
  );
}

/** With what the server has not taken over. */
export function withoutRefused(
  before: ValuesBefore,
  { operations }: SentTransaction,
  result: TransactionResult,
): ValuesBefore {
  const isRefused = (id: Id, name: string): boolean =>
    result.status === 'rejected' ||
    result.overruled.some(
      ({ object, props, field }) => object === id && (props?.includes(name) ?? field === undefined),
    );
  const refused = operations.filter(isSet).flatMap(({ object, props }) =>
    Object.keys(props)
      .filter((name) => isRefused(object, name))
      .map((name): [string, undefined] => [writeKey(object, name), undefined]),
  );
  return new Map([...before, ...refused]);
}

/** The step once one of its transactions has a result. Nothing was changed by a refused one. */
export function withResult<Step extends Unsaved>(
  { transactions, compared, ...step }: Step,
  { id, operations }: SentTransaction,
  isSaved: boolean,
): Unsaved & Omit<Step, keyof Unsaved> {
  return {
    ...step,
    transactions: transactions.filter((each) => each !== id),
    compared: isSaved
      ? [...new Set([...compared, ...operations.filter(isSet).flatMap(keysOf)])]
      : compared,
  };
}

/**
 * Lets undo bring back what was on the board when the change arrived there, instead of what the
 * person saw. An entry somebody else has removed stays, because its texts may be new.
 */
export function returningTo<Operation extends SentOperation>(
  operations: readonly Operation[],
  before: ValuesBefore,
  { compared }: Unsaved,
): Operation[] {
  const known = new Set(compared);
  return withProps(operations, (key, name, seen) => {
    if (known.has(key) || !before.has(key)) return seen;
    const value = before.get(key);
    if (value !== null || seen === null || !isEntry(name)) return value;
    // Looks hold no texts, and only the own ones among them go.
    return isCellLooks(name) ? {} : undefined;
  });
}

/**
 * Repeating builds on what undo brings back, with what others have changed in the same entry. Without
 * that, undo would not find the own value on the board, and looks of others would seem removed.
 */
export function repeatingFrom(
  { undo, redo }: Record<'undo' | 'redo', readonly HistoryOperation[]>,
  { before, isLate }: { before: ValuesBefore; isLate: boolean },
  { compared }: Unsaved,
): HistoryOperation[] {
  const known = new Set(compared);
  const seen = valuesOf(undo);
  return withProps(redo, (key, name, wanted) => {
    const arrivedAt = before.get(key);
    if (!isEntry(name) || known.has(key) || arrivedAt === undefined) return wanted;
    const change = { wanted, seen: seen.get(key) };
    return isCellLooks(name)
      ? looksOnto(arrivedAt, { ...change, isLate })
      : entryOnto(arrivedAt, change);
  });
}

interface Settled {
  readonly transaction: SentTransaction;
  readonly isSaved: boolean;
  readonly before: ValuesBefore;
  /** Properties that undo now leaves with another value than the person saw. */
  readonly changed: Set<string>;
}

/**
 * A later undo or redo that still waits. Whatever builds on a value that undo leaves different now
 * would overrule somebody else.
 */
export function correctWaiting(
  operations: readonly SentOperation[],
  step: PendingStep | undefined,
  { transaction, isSaved, before, changed }: Settled,
): SentOperation[] {
  if (step?.transactions.includes(transaction.id) !== true) {
    return operations.flatMap((operation): SentOperation[] => {
      if (!isSet(operation)) return [operation];
      if (operation.ifUnchangedSince !== undefined) {
        return withProps([operation], (key, _, value) => (changed.has(key) ? undefined : value));
      }
      for (const key of keysOf(operation)) changed.delete(key);
      return [operation];
    });
  }
  if (step.isRepeating) return [...operations];
  const corrected = returningTo(operations, before, step);
  // Looks of cells are merged one by one, so nothing that builds on them overrules anybody.
  const different = differences(operations, corrected).filter((key) => !isCellLooks(nameIn(key)));
  if (isSaved) for (const key of different) changed.add(key);
  return corrected;
}

function differences(
  former: readonly SentOperation[],
  corrected: readonly SentOperation[],
): string[] {
  const values = valuesOf(corrected);
  return [...valuesOf(former)]
    .filter(([key, value]) => !values.has(key) || !isSameValue(values.get(key), value))
    .map(([key]) => key);
}

/** The property of a key that names an object and a property. */
function nameIn(key: string): string {
  return key.slice(key.indexOf('/') + 1);
}

function valuesOf(operations: readonly SentOperation[]): ReadonlyMap<string, unknown> {
  return new Map(
    operations
      .filter(isSet)
      .flatMap(({ object, props }) =>
        Object.entries(props).map(([name, value]): [string, unknown] => [
          writeKey(object, name),
          value,
        ]),
      ),
  );
}

/** Leaves out properties without a value, and operations without properties. */
function withProps<Operation extends SentOperation>(
  operations: readonly Operation[],
  valueFor: (key: string, name: string, value: unknown) => unknown,
): Operation[] {
  return operations.flatMap((operation) => {
    if (!isSet(operation)) return [operation];
    const props = Object.entries(operation.props)
      .map(([name, value]): [string, unknown] => [
        name,
        valueFor(writeKey(operation.object, name), name, value),
      ])
      .filter(([, value]) => value !== undefined);
    return props.length === 0 ? [] : [{ ...operation, props: Object.fromEntries(props) }];
  });
}

function isSet(operation: SentOperation): operation is SetOperation {
  return operation.op === 'set';
}

function keysOf({ object, props }: SetOperation): string[] {
  return Object.keys(props).map((name) => writeKey(object, name));
}

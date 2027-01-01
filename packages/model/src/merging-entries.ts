import { isRecord, type Id } from './base.ts';
import { isEntry } from './kinds/index.ts';
import { isCellLooks } from './kinds/table-looks.ts';
import { valueOf, type BoardObject } from './objects.ts';
import type { SentOperation, SentTransaction } from './operations.ts';
import { isSameValue } from './values.ts';

/** Two people can give the first cells of a row a look at once, so there is always something to merge with. */
const noLooks = {};

type SetOperation = Extract<SentOperation, { op: 'set' }>;

/** Notes the entries as the person sees them, so that only what they change of them is saved. */
export function withBasis(
  transaction: SentTransaction,
  get: (id: Id) => BoardObject | undefined,
): SentTransaction {
  const operations = transaction.operations.map((operation) => {
    if (operation.op !== 'set' || operation.basis !== undefined) return operation;
    const object = get(operation.object);
    if (object === undefined) return operation;
    const basis = seenIn(object, operation.props);
    return Object.keys(basis).length === 0 ? operation : { ...operation, basis };
  });
  return { ...transaction, operations };
}

/** The entries that are about to change, as they are in this object. */
function seenIn(
  object: BoardObject,
  props: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const seen = Object.entries(props).flatMap(([name, value]) => {
    if (!isEntry(name) || !isRecord(value)) return [];
    const before = valueOf(object, name) ?? (isCellLooks(name) ? noLooks : undefined);
    return isRecord(before) ? [[name, before] as const] : [];
  });
  return Object.fromEntries(seen);
}

/** What somebody began to change in an earlier state, as a change of the object as it is now. */
export function changeOnto(
  now: BoardObject,
  before: BoardObject,
  props: Record<string, unknown>,
): Record<string, unknown> {
  return mergedProps(now, { props, basis: seenIn(before, props) });
}

/** Which value stays where two people have given the same thing different ones. */
type Winner = 'own' | 'others';

/**
 * The values to save. What the person has left as it was within an entry stays as it is by now. With
 * a condition, so do the looks others have given the same cells since the person saw them.
 */
export function mergedProps(
  object: BoardObject,
  { props, basis }: Pick<SetOperation, 'props' | 'basis'>,
  conditions: SetOperation['ifUnchangedSince'] = {},
): Record<string, unknown> {
  if (basis === undefined) return props;
  return Object.fromEntries(
    Object.entries(props).map(([name, value]) => {
      const current = valueOf(object, name);
      if (!isCellLooks(name)) return [name, mergedEntry(value, basis[name], current)];
      const winner = Object.hasOwn(conditions, name) ? 'others' : 'own';
      return [name, mergedLooks(value, basis[name], current, winner)];
    }),
  );
}

/**
 * The looks of a row with an own change taken back or repeated, and all that others have changed since.
 * A row that stays keeps an entry even without looks, so that there is something to merge with.
 */
export function looksReverted(wanted: unknown, written: unknown, current: unknown): unknown {
  // Somebody else has removed the row.
  if (!isRecord(current) && isRecord(written)) return current;
  return mergedLooks(wanted ?? noLooks, written ?? noLooks, current ?? noLooks, 'others');
}

/**
 * What an own change of looks comes to on top of those that were there when it arrived. The person had
 * seen others. A change that came late has left what was new.
 */
export function looksOnto(
  arrivedAt: unknown,
  { wanted, seen, isLate }: { wanted: unknown; seen: unknown; isLate: boolean },
): unknown {
  const winner = isLate ? 'others' : 'own';
  return mergedLooks(wanted, seen ?? noLooks, arrivedAt ?? noLooks, winner);
}

/** What an own change of an entry comes to on top of the entry that was there when it arrived. */
export function entryOnto(
  arrivedAt: unknown,
  { wanted, seen }: { wanted: unknown; seen: unknown },
): unknown {
  return mergedEntry(wanted, seen, arrivedAt);
}

/** Looks of cells without what the operation leaves as it is. In a large table that is most of them. */
export function withChangedLooksOnly({ basis, ...operation }: SetOperation): SetOperation {
  if (basis === undefined) return operation;
  const names = Object.keys(basis).filter(isCellLooks);
  const pairs = names.map((name) => [name, differing(operation.props[name], basis[name])] as const);
  return {
    ...operation,
    props: {
      ...operation.props,
      ...Object.fromEntries(pairs.map(([name, [value]]) => [name, value])),
    },
    basis: { ...basis, ...Object.fromEntries(pairs.map(([name, [, seen]]) => [name, seen])) },
  };
}

/** Both without the fields of cells that are the same in both. */
function differing(value: unknown, seen: unknown): [value: unknown, seen: unknown] {
  if (!isRecord(value) || !isRecord(seen)) return [value, seen];
  const without = (cells: Record<string, unknown>, others: Record<string, unknown>): unknown =>
    Object.fromEntries(
      Object.entries(cells).flatMap(([column, look]) => {
        const other = others[column];
        const fields = Object.entries(isRecord(look) ? look : {}).filter(
          ([field, each]) => !isRecord(other) || !isSameValue(each, other[field]),
        );
        return fields.length === 0 ? [] : [[column, Object.fromEntries(fields)]];
      }),
    );
  return [without(value, seen), without(seen, value)];
}

function mergedEntry(
  value: unknown,
  seen: unknown,
  current: unknown,
  winner: Winner = 'own',
): unknown {
  if (!isRecord(value) || !isRecord(seen) || !isRecord(current)) return value;
  const fields = [...new Set([...Object.keys(value), ...Object.keys(current)])];
  return Object.fromEntries(
    fields.flatMap((field) => {
      const isLeft = isSameValue(value[field], seen[field]);
      const isLost = winner === 'others' && !isSameValue(current[field], seen[field]);
      const source = isLeft || isLost ? current : value;
      return Object.hasOwn(source, field) ? [[field, source[field]]] : [];
    }),
  );
}

/** Every cell on its own, and within a cell its size apart from the rest. */
function mergedLooks(value: unknown, seen: unknown, current: unknown, winner: Winner): unknown {
  if (!isRecord(value) || !isRecord(seen) || !isRecord(current)) return value;
  // Cells the change does not name stay as they are, which costs nothing even in a long row.
  const named = new Set([...Object.keys(value), ...Object.keys(seen)]);
  const looks = new Map(Object.entries(current));
  for (const column of named) {
    const [look, before, now] = [value, seen, current].map((cells) => cells[column] ?? noLooks);
    const merged = mergedEntry(look, before, now, winner);
    if (isRecord(merged) && Object.keys(merged).length === 0) looks.delete(column);
    else looks.set(column, merged);
  }
  return Object.fromEntries(looks);
}

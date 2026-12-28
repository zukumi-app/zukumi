import { isObjectKind } from './kinds/index.ts';
import type { Id } from './base.ts';
import { convertObject } from './convert.ts';
import { valueOf, type HistoryStep, type HistoryView } from './history-step.ts';
import { parentReference } from './kinds/definition.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import type { HistoryOperation, SentOperation } from './operations.ts';
import { detachedReferences } from './references.ts';
import { isAccepted } from './settle-references.ts';

interface Reversal {
  readonly view: Pick<HistoryView, 'get'>;
  readonly undo: HistoryOperation[];
  readonly redo: HistoryOperation[];
  readonly created: Set<Id>;
  /** What converting starts from, if the same gesture has changed the object before. */
  readonly changed: Map<Id, BoardObject>;
}

/**
 * Operations that take a gesture back and repeat it. The view has to show the state before the
 * gesture. Text is left out, except where it comes and goes with its object.
 */
export function reverseOperations(
  operations: readonly SentOperation[],
  view: Pick<HistoryView, 'get'>,
): Pick<HistoryStep, 'undo' | 'redo'> {
  const reversal: Reversal = { view, undo: [], redo: [], created: new Set(), changed: new Map() };
  for (const operation of operations) {
    if (!reversal.created.has(operation.object)) addReverse(operation, reversal);
  }
  return { undo: reversal.undo, redo: reversal.redo };
}

function addReverse(operation: SentOperation, reversal: Reversal): void {
  const { undo, redo, created } = reversal;
  const { object: id } = operation;
  switch (operation.op) {
    case 'create':
      created.add(id);
      undo.unshift({ op: 'delete', object: id });
      redo.push({ op: 'restore', object: id });
      break;
    case 'restore':
      undo.unshift({ op: 'delete', object: id });
      redo.push({ op: 'restore', object: id });
      break;
    case 'delete':
      undo.unshift({ op: 'restore', object: id });
      redo.push({ op: 'delete', object: id });
      break;
    case 'set':
      addReverseSet(operation, reversal);
      break;
    case 'convert':
      addReverseConversion(operation, reversal);
      break;
    case 'text':
      break;
  }
}

function addReverseSet(
  { object: id, props }: Extract<SentOperation, { op: 'set' }>,
  { view, undo, redo, changed }: Reversal,
): void {
  const object = view.get(id);
  if (object === undefined) return;
  const before = Object.keys(props).map((name): [string, unknown] => [name, valueOf(object, name)]);
  undo.unshift({ op: 'set', object: id, props: Object.fromEntries(before) });
  redo.push({ op: 'set', object: id, props });
  changed.set(id, withProps(changed.get(id) ?? object, props));
}

function addReverseConversion(
  { object: id, kind }: Extract<SentOperation, { op: 'convert' }>,
  { view, undo, redo, changed }: Reversal,
): void {
  const object = changed.get(id) ?? view.get(id);
  if (object === undefined) return;
  const converted = isObjectKind(kind) ? convertObject(object, kind, null) : null;
  if (converted === null || converted === object) return;
  // Sets the exact place again, which keeping the centre may miss by a hair.
  const { left, wasIn } = leftHolder(object, converted, view);
  undo.unshift({ op: 'convert', object: id, kind: object.kind }, placeOf(object, wasIn));
  redo.push({ op: 'convert', object: id, kind: converted.kind }, placeOf(converted, left));
  changed.set(id, converted);
}

function placeOf(
  { id, props: { x, y } }: BoardObject,
  references: Readonly<Record<string, unknown>>,
): HistoryOperation {
  return { op: 'set', object: id, props: { x, y, ...references } };
}

/** The server takes an object out of a holder that does not accept its new kind, such as a stack. */
function leftHolder(
  object: BoardObject,
  converted: BoardObject,
  view: Pick<HistoryView, 'get'>,
): Record<'left' | 'wasIn', Readonly<Record<string, unknown>>> {
  const isAcceptedBy = (target: Id): boolean => {
    const holder = view.get(target);
    return holder === undefined || isAccepted(parentReference, converted, holder);
  };
  const left = detachedReferences(converted, isAcceptedBy, (target) => view.get(target)) ?? {};
  const wasIn = Object.fromEntries(
    Object.keys(left).map((name): [string, unknown] => [name, valueOf(object, name)]),
  );
  return { left, wasIn };
}

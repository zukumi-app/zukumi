import {
  createdObject,
  newHolders,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
} from '@zukumi/model';
import { changedOperation, withSentProps } from '../assembled.ts';

type Height = (id: Id) => number | undefined;

/**
 * Adds what follows from a change: every object belongs to the innermost frame it lies in now. That
 * also goes for objects that nobody touched, when a frame has moved over them.
 */
export function withHolders(
  operations: readonly Operation[],
  document: DocumentView,
  height: Height,
): Operation[] {
  const changed = new Map<Id, BoardObject>();
  for (const operation of operations) {
    const after = resultOf(operation, changed.get(operation.object), document);
    if (after !== null) changed.set(operation.object, after);
  }
  if (changed.size === 0) return [...operations];
  const holders = newHolders(changed, document, height);
  const completed = operations.map((operation): Operation => {
    const parent = holders.get(operation.object);
    if (parent === undefined || (operation.op !== 'create' && operation.op !== 'set')) {
      return operation;
    }
    holders.delete(operation.object);
    return changedOperation(operation, { parent });
  });
  const others = [...holders].map(([object, parent]): Operation => ({
    op: 'set',
    object,
    props: { parent },
  }));
  return [...completed, ...others];
}

/** The object after a change, null if the change has nothing to do with places. */
function resultOf(
  operation: Operation,
  earlier: BoardObject | undefined,
  document: DocumentView,
): BoardObject | null {
  if (operation.op === 'create') return createdObject(operation);
  if (operation.op !== 'set') return null;
  const before = earlier ?? document.get(operation.object);
  if (before === undefined) return null;
  return withSentProps(before, operation.props);
}

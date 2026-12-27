import {
  completeObject,
  newHolders,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
} from '@zukumi/model';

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
    // The parent is a property of every kind.
    return { ...operation, props: { ...operation.props, parent } } as Operation;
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
  if (operation.op === 'create') {
    const { object: id, kind, props } = operation;
    // Kind and properties come from the same operation.
    return completeObject({
      id,
      kind,
      props,
      texts: {},
      createdSeq: 0,
      changedSeqs: {},
    } as unknown as BoardObject);
  }
  if (operation.op !== 'set') return null;
  const before = earlier ?? document.get(operation.object);
  if (before === undefined) return null;
  return { ...before, props: { ...before.props, ...operation.props } } as BoardObject;
}

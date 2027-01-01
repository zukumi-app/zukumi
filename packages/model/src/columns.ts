import type { Id } from './base.ts';
import type { Direction } from './direction.ts';
import { kinds } from './kinds/index.ts';
import { withSentProps, type BoardObject, type ObjectOf } from './objects.ts';
import type { Operation } from './operations.ts';

/** What follows one after the other, as it stands from left to right. */
export function fromTheLeft<Each>(all: readonly Each[], direction: Direction): readonly Each[] {
  return direction === 'rtl' ? all.toReversed() : all;
}

function isColumned(object: BoardObject): object is ObjectOf<'kanban'> | ObjectOf<'table'> {
  return object.kind === 'kanban' || object.kind === 'table';
}

function widthOf(object: ObjectOf<'kanban'> | ObjectOf<'table'>): number {
  return object.kind === 'table'
    ? kinds.table.size(object.props).width
    : kinds.kanban.size(object.props).width;
}

/** Objects lie at their left edge, so whatever runs from the right has to move to grow on the left. */
export function keepingFirstColumn(
  before: BoardObject,
  after: BoardObject,
  direction: Direction,
): { readonly x?: number } {
  if (direction === 'ltr' || !isColumned(before) || !isColumned(after)) return {};
  const wider = widthOf(after) - widthOf(before);
  return wider === 0 ? {} : { x: before.props.x - wider };
}

/** The same for changes that are about to be made. */
export function withFirstColumnKept(
  operations: readonly Operation[],
  get: (id: Id) => BoardObject | undefined,
  direction: Direction,
): Operation[] {
  return operations.map((operation) => {
    if (operation.op !== 'set') return operation;
    const before = get(operation.object);
    if (before === undefined) return operation;
    const place = keepingFirstColumn(before, withSentProps(before, operation.props), direction);
    return { ...operation, props: { ...operation.props, ...place } };
  });
}

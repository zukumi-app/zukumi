import { isCellLooks } from './kinds/table-looks.ts';
import type { BoardObject } from './objects.ts';
import { textProperty } from './writes.ts';

type Lockable = Pick<BoardObject, 'kind' | 'props'>;

/** A lock holds the rows and columns of a table. Its cells stay open, because they are there to be filled. */
function hasOpenCells({ kind }: Pick<Lockable, 'kind'>): boolean {
  return kind === 'table';
}

/** Whether a lock keeps everybody from writing in the object. */
export function areTextsLocked(object: Lockable): boolean {
  return object.props.locked && !hasOpenCells(object);
}

/** Whether a property can change despite a lock: the lock itself, and what a cell says or looks like. */
export function passesLock(
  object: Pick<Lockable, 'kind'>,
  property: string,
  changedTogether: Readonly<Record<string, unknown>> = {},
): boolean {
  if (property === 'locked') return true;
  if (!hasOpenCells(object)) return false;
  if (property.startsWith(textProperty(''))) return true;
  // The looks that come and go with a row or a column belong to it.
  return isCellLooks(property) && !Object.keys(changedTogether).some(isLine);
}

function isLine(name: string): boolean {
  return name.startsWith('rows/') || name.startsWith('columns/');
}

import type { BoardObject, Operation } from '@zukumi/model';
import { cellPlace, lookOf, withLooks, type CellPlace, type LookMark } from '@zukumi/model/tables';
import { withSize } from '../kinds/table/cell-style';

type Table = Extract<BoardObject, { kind: 'table' }>;

/** How large the cell being written in is. */
export interface CellSize {
  /** `null` while it follows the table. */
  readonly own: number | null;
  readonly table: number;
}

/** Gives the whole cell a size. `null` for that of the table. */
export interface SizeCommand {
  readonly type: 'size';
  readonly fontSize: number | null;
}

function cellIn(object: BoardObject, field: string): readonly [Table, CellPlace] | null {
  const place = cellPlace(field);
  return object.kind !== 'table' || place === null ? null : [object, place];
}

/** `null` for a text whose size belongs to the whole object. */
export function cellSizeOf(object: BoardObject, field: string): CellSize | null {
  const cell = cellIn(object, field);
  if (cell === null) return null;
  const [{ props }, place] = cell;
  return { own: lookOf(props, place).fontSize ?? null, table: props.fontSize };
}

/** What the first character in the field will look like. */
export function startMarksOf(object: BoardObject, field: string): readonly LookMark[] {
  const cell = cellIn(object, field);
  return cell === null ? [] : (lookOf(cell[0].props, cell[1]).marks ?? []);
}

export interface Resized {
  readonly object: BoardObject;
  readonly operation: Operation;
}

export function resizedCell(
  object: BoardObject,
  field: string,
  fontSize: number | null,
): Resized | null {
  const cell = cellIn(object, field);
  if (cell === null) return null;
  const [table, place] = cell;
  const looks = withLooks(table.props, [[place, withSize(lookOf(table.props, place), fontSize)]]);
  if (Object.keys(looks).length === 0) return null;
  return {
    object: { ...table, props: { ...table.props, ...looks } },
    operation: { op: 'set', object: table.id, props: looks },
  };
}

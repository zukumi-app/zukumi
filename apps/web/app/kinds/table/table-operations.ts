import type { ObjectTemplate } from '@zukumi/engine';
import {
  entriesOf,
  kinds,
  leastTableCell,
  tableCell,
  tableOf,
  type Id,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import { rankBehind, rankMoved, type Entry } from '../ranks';

type Table = ObjectOf<'table'>;
/** Rows and columns behave alike, only their sizes have different names. */
export type TableLine = 'rows' | 'columns';

/** What the table tool creates: empty rows and columns in the usual sizes. */
export function tableTemplate(
  { rows, columns }: Readonly<Record<TableLine, number>>,
  look: { readonly header: boolean },
  newId: () => Id,
): ObjectTemplate<'table'> {
  const entries = tableOf(rows, columns, newId);
  return { kind: 'table', props: { ...kinds.table.defaults(), ...look, ...entries } };
}

export function linesOf(table: Pick<ObjectTemplate, 'props'>, line: TableLine): Id[] {
  return entriesIn(table, line).map(({ id }) => id);
}

export function hasRoomFor(table: Table, line: TableLine): boolean {
  return linesOf(table, line).length < (kinds.table.collections[line]?.most ?? 0);
}

/** Adds an empty row or column behind another one, or before the first. */
export function insertLine(
  table: Table,
  line: TableLine,
  after: Id | null,
  id: Id,
): Operation | null {
  if (!hasRoomFor(table, line)) return null;
  const rank = rankBehind(entriesIn(table, line), after);
  const { width, height } = tableCell[table.props.density];
  const size = line === 'rows' ? { height } : { width };
  return change(table, { [`${line}/${id}`]: { rank, ...size } });
}

/** The last row and the last column stay, the table itself can be deleted. */
export function removeLine(table: Table, line: TableLine, id: Id): Operation | null {
  if (linesOf(table, line).length <= 1) return null;
  return change(table, { [`${line}/${id}`]: null });
}

/** Exchanges the place with the neighbour. `null` at the end of the table. */
export function moveLine(table: Table, line: TableLine, id: Id, by: -1 | 1): Operation | null {
  const rank = rankMoved(entriesIn(table, line), id, by);
  if (rank === null) return null;
  return change(table, { [`${line}/${id}`]: { ...entryOf(table, line, id), rank } });
}

export function leastSize(line: TableLine): number {
  return line === 'rows' ? leastTableCell.height : leastTableCell.width;
}

export function resizeLine(table: Table, line: TableLine, id: Id, size: number): Operation {
  const length = Math.max(leastSize(line), Math.round(size));
  const entry = entryOf(table, line, id);
  const measure = line === 'rows' ? { height: length } : { width: length };
  return {
    op: 'set',
    object: table.id,
    props: { [`${line}/${id}`]: { ...entry, ...measure } },
  };
}

export function sizeOf(table: Table, line: TableLine, id: Id): number {
  const { height, width } = { height: 0, width: 0, ...entryOf(table, line, id) };
  return line === 'rows' ? height : width;
}

function entryOf({ props }: Table, line: TableLine, id: Id): object {
  return (line === 'rows' ? props[`rows/${id}`] : props[`columns/${id}`]) ?? {};
}

function entriesIn({ props }: Pick<ObjectTemplate, 'props'>, line: TableLine): Entry[] {
  return entriesOf(props, line);
}

function change({ id: object }: Table, props: Record<string, unknown>): Operation {
  return { op: 'set', object, props };
}

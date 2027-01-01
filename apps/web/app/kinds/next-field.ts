import {
  cellField,
  kanbanColumnsOf,
  lanesOf,
  type BoardObject,
  type Id,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import type { WritingKey } from '../writing/writing-keys';
import { insertLine, linesOf, type TableLine } from './table/table-operations';

/** Where writing goes on within the same object. */
export interface NextField {
  readonly field: string;
  /** What has to be there first. */
  readonly operations: readonly Operation[];
}

/** The field a key leads to, `null` if it leads out of the object. */
export function nextField(
  object: BoardObject,
  field: string,
  key: WritingKey,
  newId: () => Id,
): NextField | null {
  if (object.kind === 'table') return nextCell(object, field, key, newId);
  const fields = fieldsInOrder(object);
  return fields === null ? null : nextOf(fields, field, key);
}

function fieldsInOrder(object: BoardObject): string[] | null {
  if (object.kind === 'card') return ['text', 'description'];
  if (object.kind === 'kanban') {
    return ['text', ...kanbanColumnsOf(object.props).map(({ id }) => `title/${id}`)];
  }
  if (object.kind !== 'lanes') return null;
  return ['text', ...lanesOf(object.props).map(({ id }) => `title/${id}`)];
}

/** Tab goes through the fields one after the other and leaves the object behind the last. */
function nextOf(fields: readonly string[], field: string, key: WritingKey): NextField | null {
  const by = key === 'next_right' ? 1 : -1;
  if (by === -1 && key !== 'previous') return null;
  const next = fields[fields.indexOf(field) + by];
  return next === undefined ? null : { field: next, operations: [] };
}

/** Keys that lead to the cell beside, or nowhere from the edge. */
const steps: ReadonlyMap<WritingKey, { readonly down: number; readonly along: number }> = new Map([
  ['next_below', { down: 1, along: 0 }],
  ['down', { down: 1, along: 0 }],
  ['up', { down: -1, along: 0 }],
  ['left', { down: 0, along: -1 }],
  ['right', { down: 0, along: 1 }],
]);

/** Behind the last cell a new row begins, as people know it from other programs. */
function nextCell(
  table: ObjectOf<'table'>,
  field: string,
  key: WritingKey,
  newId: () => Id,
): NextField | null {
  const [rows, columns] = [linesOf(table, 'rows'), linesOf(table, 'columns')];
  const [, row = '', column = ''] = field.split('/');
  const [down, along] = [rows.indexOf(row), columns.indexOf(column)];
  if (down < 0 || along < 0) return null;
  const step = steps.get(key);
  if (step !== undefined) return cellAt(down + step.down, along + step.along);
  if (key === 'previous') return cellBefore(down, along);
  if (key !== 'next_right') return null;
  return (
    cellAt(down, along + 1) ?? cellAt(down + 1, 0) ?? nextInNewLine(table, 'rows', row, newId())
  );

  function cellBefore(rowAt: number, columnAt: number): NextField | null {
    return cellAt(rowAt, columnAt - 1) ?? cellAt(rowAt - 1, columns.length - 1);
  }
  function cellAt(rowAt: number, columnAt: number): NextField | null {
    const [toRow, toColumn] = [rows[rowAt], columns[columnAt]];
    if (toRow === undefined || toColumn === undefined) return null;
    return { field: `cell/${toRow}/${toColumn}`, operations: [] };
  }
}

/** Both Tab and the buttons at the edge continue in the first cell of the new line. */
export function nextInNewLine(
  table: ObjectOf<'table'>,
  line: TableLine,
  after: Id,
  added: Id,
): NextField | null {
  const [first] = linesOf(table, line === 'rows' ? 'columns' : 'rows');
  if (first === undefined || table.props.locked) return null;
  const operation = insertLine(table, line, after, added);
  if (operation === null) return null;
  const field = line === 'rows' ? cellField(added, first) : cellField(first, added);
  return { field, operations: [operation] };
}

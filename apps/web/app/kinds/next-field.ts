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
  switch (object.kind) {
    case 'table':
      return nextCell(object, field, key, newId);
    case 'card':
      return nextOf(['text', 'description'], field, key);
    case 'kanban':
      return nextOf(
        ['text', ...kanbanColumnsOf(object.props).map(({ id }) => `title/${id}`)],
        field,
        key,
      );
    case 'lanes':
      return nextOf(['text', ...lanesOf(object.props).map(({ id }) => `title/${id}`)], field, key);
    default:
      return null;
  }
}

/** Tab goes through the fields one after the other and leaves the object behind the last. */
function nextOf(fields: readonly string[], field: string, key: WritingKey): NextField | null {
  const by = key === 'next_right' ? 1 : -1;
  if (by === -1 && key !== 'previous') return null;
  const next = fields[fields.indexOf(field) + by];
  return next === undefined ? null : { field: next, operations: [] };
}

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
  if (key === 'next_below' || key === 'down') return cellAt(down + 1, along);
  if (key === 'up') return cellAt(down - 1, along);
  if (key === 'left') return cellAt(down, along - 1);
  if (key === 'right') return cellAt(down, along + 1);
  if (key === 'previous') return cellAt(down, along - 1) ?? cellAt(down - 1, columns.length - 1);
  if (key !== 'next_right') return null;
  const next = cellAt(down, along + 1) ?? cellAt(down + 1, 0);
  if (next !== null) return next;
  return nextInNewLine(table, 'rows', row, newId());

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
  if (first === undefined) return null;
  const operation = insertLine(table, line, after, added);
  if (operation === null) return null;
  const field = line === 'rows' ? cellField(added, first) : cellField(first, added);
  return { field, operations: [operation] };
}

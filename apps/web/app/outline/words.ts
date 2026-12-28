import {
  acceptsField,
  captionsOf,
  cellField,
  columnsOf,
  columnTitleField,
  kanbanColumnsOf,
  lanesOf,
  plainText,
  rowsOf,
  type BoardObject,
} from '@zukumi/model';

/** The texts of an object people write in, in the order they read them. */
export function fieldsOf(object: BoardObject): string[] {
  const { kind } = object;
  // Whatever it may contain, only its writer gets to see it.
  if (kind === 'hidden_sheet') return [];
  if (kind === 'table') return rowsOfCells(object).flat();
  if (kind === 'kanban') {
    return ['text', ...kanbanColumnsOf(object.props).map(({ id }) => columnTitleField(id))];
  }
  if (kind === 'lanes') return ['text', ...lanesOf(object.props).map(({ id }) => `title/${id}`)];
  if (kind === 'card') return ['text', 'description'];
  if (kind === 'connector') {
    const written = captionsOf(object).map(({ field }) => field);
    return written.length === 0 ? ['text'] : written;
  }
  return acceptsField(object, 'text') ? ['text'] : [];
}

export function rowsOfCells({ props }: Extract<BoardObject, { kind: 'table' }>): string[][] {
  const columns = columnsOf(props);
  return rowsOf(props).map((row) => columns.map((column) => cellField(row.id, column.id)));
}

export function textIn({ texts }: BoardObject, field: string): string {
  const content = texts[field]?.content;
  return content === undefined ? '' : plainText(content).trim();
}

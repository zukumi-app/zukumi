import type { Id } from './base.ts';
import { cellField, columnsOf, rowsOf, table as tableKind } from './kinds/table.ts';
import type { ObjectOf } from './objects.ts';
import { plainText } from './rich-text.ts';
import { without } from './typed-object.ts';

/** What a table says, row by row as it stands on the board, empty where nobody has written. */
export function tableCells({ props, texts }: ObjectOf<'table'>): string[][] {
  const columns = columnsOf(props);
  return rowsOf(props).map((row) =>
    columns.map((column) => {
      const content = texts[cellField(row.id, column.id)]?.content;
      return content === undefined ? '' : plainText(content);
    }),
  );
}

/** The table with a single row or column. A row only names the columns if it did so before. */
export function tableWithOnly(
  table: ObjectOf<'table'>,
  line: `${'rows' | 'columns'}/${Id}`,
): ObjectOf<'table'> {
  const isRow = line.startsWith('rows/');
  const rows = rowsOf(table.props).map(({ id }) => `rows/${id}` as const);
  const columns = columnsOf(table.props).map(({ id }) => `columns/${id}` as const);
  const others = (isRow ? rows : columns).filter((name) => name !== line);
  const props = {
    ...without(table.props, ...others),
    header: table.props.header && (!isRow || line === rows[0]),
  };
  const gone = Object.keys(table.texts).filter((field) => !tableKind.acceptsField(props, field));
  return { ...table, props, texts: without(table.texts, ...gone) };
}

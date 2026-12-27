import { cellField, columnsOf, rowsOf } from './kinds/table.ts';
import { type ObjectOf } from './objects.ts';
import { plainText } from './rich-text.ts';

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

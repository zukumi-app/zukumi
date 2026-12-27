import { cellField, columnsOf, kinds, rowsOf, type BoardObject } from '@zukumi/model';

/** The text to write in if nobody has pointed at a special one, null for kinds without any. */
export function mainFieldOf({ kind, props }: BoardObject): string | null {
  if (kind === 'table') {
    const [[row], [column]] = [rowsOf(props), columnsOf(props)];
    return row === undefined || column === undefined ? null : cellField(row.id, column.id);
  }
  const [field] = kinds[kind].textFields;
  return field ?? null;
}

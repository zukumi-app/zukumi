import { kinds, type Id } from '@zukumi/model';
import type { NewContent } from '../kinds/plain-content';
import { linesOf, tableTemplate } from '../kinds/table/table-operations';
import type { NoteRows } from './note-rows';

const { rows: mostRows, columns: mostColumns } = kinds.table.collections;

/** A table with the same rows and columns. `null` if there are more than a table can have. */
export function tableFrom(
  rows: NoteRows,
  look: { readonly header: boolean },
  newId: () => Id,
): Pick<NewContent, 'template' | 'texts'> | null {
  if (isTableTooLarge(rows)) return null;
  const columns = widthOf(rows);
  const template = tableTemplate({ rows: rows.length, columns }, look, newId);
  const [rowIds, columnIds] = [linesOf(template, 'rows'), linesOf(template, 'columns')];
  const texts = rows.flatMap((row, down) =>
    row.flatMap((text, along) =>
      text === '' ? [] : [[`cell/${rowIds[down] ?? ''}/${columnIds[along] ?? ''}`, text]],
    ),
  );
  return { template, texts: Object.fromEntries(texts) as Record<string, string> };
}

export function isTableTooLarge(rows: NoteRows): boolean {
  return rows.length > (mostRows?.most ?? 0) || widthOf(rows) > (mostColumns?.most ?? 0);
}

function widthOf(rows: NoteRows): number {
  return Math.max(0, ...rows.map(({ length }) => length));
}

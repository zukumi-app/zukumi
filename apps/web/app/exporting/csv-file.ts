import {
  contentRows,
  toCsv,
  type BoardObject,
  type ContentFacts,
  type ContentRow,
  type Id,
} from '@zukumi/model';

const columns = [
  'kind',
  'text',
  'description',
  'frame',
  'color',
  'labels',
  'votes',
  'assignee',
  'due',
  'done',
] as const;
type Column = (typeof columns)[number];
type Color = NonNullable<ContentRow['color']>;
type Translate = (
  key:
    | `exporting.columns.${Column}`
    | `exporting.done.${'yes' | 'no'}`
    | `kind.${BoardObject['kind']}`
    | `color.${Color}`,
) => string;

/**
 * What stands on the board as a table for other programs. Its names are in the language of the
 * person. Numbers and days always look the same: digits only, and YYYY-MM-DD.
 */
export function csvFile(
  objects: Iterable<BoardObject>,
  facts: ContentFacts,
  text: Translate,
  /** Empty for somebody whose name is not known any more. */
  nameOf: (person: Id) => string,
): string {
  const cellOf = (row: ContentRow, column: Column): string => {
    switch (column) {
      case 'kind':
        return text(`kind.${row.kind}`);
      case 'color':
        return row.color === null ? '' : text(`color.${row.color}`);
      case 'labels':
        return row.labels.join(', ');
      case 'votes':
        return row.votes === null ? '' : String(row.votes);
      case 'assignee':
        return row.assignee === null ? '' : nameOf(row.assignee);
      case 'due':
        return row.due ?? '';
      case 'done':
        return row.done === null ? '' : text(`exporting.done.${row.done ? 'yes' : 'no'}`);
      default:
        return row[column];
    }
  };
  return toCsv([
    columns.map((column) => text(`exporting.columns.${column}`)),
    ...contentRows(objects, facts).map((row) => columns.map((column) => cellOf(row, column))),
  ]);
}

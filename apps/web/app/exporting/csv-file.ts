import {
  contentRows,
  toCsv,
  type BoardObject,
  type ContentFacts,
  type ContentRow,
  type Id,
  type InkColor,
  type PaperColor,
} from '@zukumi/model';
import { colorWord } from '../selection/color-word';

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
type Translate = (
  key:
    | `exporting.columns.${Column}`
    | `exporting.done.${'yes' | 'no'}`
    | `kind.${BoardObject['kind']}`
    | `color.${InkColor | PaperColor}`,
) => string;

type Cells = Readonly<Record<Column, (row: ContentRow) => string>>;

/** One entry for each column. Whatever is not set stays empty. */
function cellsWith(text: Translate, nameOf: (person: Id) => string): Cells {
  return {
    kind: ({ kind }) => text(`kind.${kind}`),
    text: ({ text: words }) => words,
    description: ({ description }) => description,
    frame: ({ frame }) => frame,
    color: ({ color }) => (color === null ? '' : colorWord(color, text)),
    labels: ({ labels }) => labels.join(', '),
    votes: ({ votes }) => (votes === null ? '' : String(votes)),
    assignee: ({ assignees }) =>
      assignees
        .map(nameOf)
        .filter((name) => name !== '')
        .join(', '),
    due: ({ due }) => due ?? '',
    done: ({ done }) => (done === null ? '' : text(`exporting.done.${done ? 'yes' : 'no'}`)),
  };
}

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
  const cells = cellsWith(text, nameOf);
  return toCsv([
    columns.map((column) => text(`exporting.columns.${column}`)),
    ...contentRows(objects, facts).map((row) => columns.map((column) => cells[column](row))),
  ]);
}

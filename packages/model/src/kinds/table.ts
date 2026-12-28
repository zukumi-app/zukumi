import { tokens } from '@zukumi/design';
import { z } from 'zod';
import type { Id } from '../base.ts';
import { orderRun } from '../order-run.ts';
import { recordOf } from '../typed-object.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  entriesOf,
  lengthSchema,
  plainKind,
  rankedShape,
  withEntries,
  withStoredEntries,
  type BaseProps,
  type KindDefinition,
  type Ranked,
} from './definition.ts';

const { columnWidth, rowHeight } = tokens.boardObjects.table;

export interface TableRow extends Ranked {
  height: number;
}
export interface TableColumn extends Ranked {
  width: number;
}
export interface TableProps extends BaseProps {
  /** Whether the first row names the columns. */
  header: boolean;
  [row: `rows/${string}`]: TableRow | null;
  [column: `columns/${string}`]: TableColumn | null;
}

const schema = z.strictObject({ ...baseShape, header: z.boolean() });
const collections = {
  rows: { entry: z.strictObject({ ...rankedShape, height: lengthSchema }), most: 100 },
  columns: { entry: z.strictObject({ ...rankedShape, width: lengthSchema }), most: 30 },
};
const complete: z.ZodType<TableProps> = withEntries(schema, collections);
const stored: z.ZodType<TableProps> = withStoredEntries(schema, collections);

/** Choices the table tool remembers. */
export const tableToolSchema = schema.pick({ header: true });

/** Starting sizes of a new row and a new column. */
export const tableCell = { width: columnWidth, height: rowHeight } as const;
/** Smaller ones could no longer be read or hit. */
export const leastTableCell = { width: 48, height: 32 } as const;

/** Cells have a text each: `cell/<row>/<column>`. */
export const table: KindDefinition<TableProps> = {
  schema: complete,
  createSchema: completing(complete, baseDefaults),
  changeSchema: withEntries(schema.exactPartial(), collections),
  storedSchema: completing(stored, baseDefaults),
  added: baseDefaults,
  ...plainKind,
  collections,
  textFields: [],
  acceptsField: (props, field) => {
    const [area, row, column, ...rest] = field.split('/');
    if (area !== 'cell' || row === undefined || column === undefined || rest.length > 0)
      return false;
    return Boolean(props[`rows/${row}`]) && Boolean(props[`columns/${column}`]);
  },
  abilities: { turnsAround: null, resizes: 'none', connectable: true, holds: [] },
  defaults: () => ({ ...baseDefaults, header: true }),
  size: (props) => ({
    width: columnsOf(props).reduce((sum, { value }) => sum + value.width, 0),
    height: rowsOf(props).reduce((sum, { value }) => sum + value.height, 0),
  }),
};

/** Name of the text in a cell. */
export function cellField(row: Id, column: Id): string {
  return `cell/${row}/${column}`;
}

/** Rows and columns of a new table in their usual size, with ids from the caller. */
export function tableOf(
  rows: number,
  columns: number,
  newId: () => Id,
): Record<`rows/${string}`, TableRow> & Record<`columns/${string}`, TableColumn> {
  const rowNames = Array.from({ length: rows }, () => `rows/${newId()}` as const);
  const columnNames = Array.from({ length: columns }, () => `columns/${newId()}` as const);
  const rowRanks = orderRun(null, null, rows);
  const columnRanks = orderRun(null, null, columns);
  return {
    ...recordOf(rowNames, (_name, index) => ({
      height: rowHeight,
      rank: rowRanks[index] ?? '',
    })),
    ...recordOf(columnNames, (_name, index) => ({
      width: columnWidth,
      rank: columnRanks[index] ?? '',
    })),
  };
}

/** From top to bottom. */
export function rowsOf(props: TableProps): { id: Id; value: TableRow }[] {
  return entriesOf(props, 'rows');
}

/** From left to right. */
export function columnsOf(props: TableProps): { id: Id; value: TableColumn }[] {
  return entriesOf(props, 'columns');
}

import { tokens } from '@zukumi/design';
import { z } from 'zod';
import type { Id } from '../base.ts';
import { orderRun } from '../order-run.ts';
import { recordOf } from '../typed-object.ts';
import { densitySchema, silentDensity, storedDensity, type Density } from './density.ts';
import { fontSizeSchema } from '../font-size.ts';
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
import {
  cellLooksSchema,
  lookOf,
  withLooks,
  type CellLook,
  type CellLooks,
  type CellPlace,
  type ChangedLooks,
} from './table-looks.ts';
import { alignSchema, verticalAlignSchema } from './text-look.ts';

const { fontSize, columnWidth, rowHeight } = tokens.boardObjects.table;

export interface TableRow extends Ranked {
  height: number;
}
export interface TableColumn extends Ranked {
  width: number;
}
export interface TableProps extends BaseProps {
  /** Whether the first row names the columns. */
  header: boolean;
  density: Density;
  /** Of every cell without a size of its own. */
  fontSize: number;
  align: z.infer<typeof alignSchema>;
  verticalAlign: z.infer<typeof verticalAlignSchema>;
  [row: `rows/${string}`]: TableRow | null;
  [column: `columns/${string}`]: TableColumn | null;
  /** By row. */
  [looks: `looks/${string}`]: CellLooks | null;
}

const schema = z.strictObject({
  ...baseShape,
  header: z.boolean(),
  density: densitySchema,
  fontSize: fontSizeSchema,
  align: alignSchema,
  verticalAlign: verticalAlignSchema,
});
const collections = {
  rows: { entry: z.strictObject({ ...rankedShape, height: lengthSchema }), most: 100 },
  columns: { entry: z.strictObject({ ...rankedShape, width: lengthSchema }), most: 30 },
  // More than rows, because one can go while somebody else changes how it looks.
  looks: { entry: cellLooksSchema, most: 200 },
};
/** Tables that say nothing about their text keep it small and at the top. */
const silentLook = {
  ...silentDensity,
  fontSize: 16,
  align: 'start',
  verticalAlign: 'top',
} as const;
const added = { ...baseDefaults, ...silentLook };

const complete: z.ZodType<TableProps> = withEntries(schema, collections);
const stored: z.ZodType<TableProps> = withStoredEntries(
  schema.extend({
    ...storedDensity,
    fontSize: fontSizeSchema.default(silentLook.fontSize),
    align: alignSchema.default(silentLook.align),
    verticalAlign: verticalAlignSchema.default(silentLook.verticalAlign),
  }),
  collections,
);

/** Choices the table tool remembers. */
export const tableToolSchema = schema.pick({ header: true });

/** Starting sizes of a new row and a new column. */
export const tableCell = {
  compact: { width: 160, height: 48 },
  regular: { width: columnWidth, height: rowHeight },
} as const;
/** Smaller ones could no longer be read or hit. */
export const leastTableCell = { width: 48, height: 32 } as const;

/** Cells have a text each: `cell/<row>/<column>`. */
export const table: KindDefinition<TableProps> = {
  schema: complete,
  createSchema: completing(complete, added),
  changeSchema: withEntries(schema.exactPartial(), collections),
  storedSchema: completing(stored, added),
  added,
  ...plainKind,
  collections,
  textFields: [],
  acceptsField: (props, field) => {
    const [area, row, column, ...rest] = field.split('/');
    if (area !== 'cell' || row === undefined || column === undefined || rest.length > 0)
      return false;
    return Boolean(props[`rows/${row}`]) && Boolean(props[`columns/${column}`]);
  },
  abilities: { turnsAround: null, resizes: 'free', connectable: true, holds: [] },
  defaults: () => ({
    ...added,
    density: 'regular',
    header: true,
    fontSize,
    verticalAlign: 'middle',
  }),
  size: (props) => ({
    width: columnsOf(props).reduce((sum, { value }) => sum + value.width, 0),
    height: rowsOf(props).reduce((sum, { value }) => sum + value.height, 0),
  }),
};

/** Name of the text in a cell. */
export function cellField(row: Id, column: Id): string {
  return `cell/${row}/${column}`;
}

/** The place a text of a table has. Null for any other field. */
export function cellPlace(field: string): CellPlace | null {
  const [area, row, column] = field.split('/');
  return area !== 'cell' || row === undefined || column === undefined ? null : { row, column };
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

/** From the first to the last. The language of the board decides where the first one stands. */
export function columnsOf(props: TableProps): { id: Id; value: TableColumn }[] {
  return entriesOf(props, 'columns');
}

export type TableLine = 'rows' | 'columns';

/** The letters of a cell, as large as in the table unless it has a size of its own. */
export function cellFontSize(props: TableProps, cell: CellPlace): number {
  return lookOf(props, cell).fontSize ?? props.fontSize;
}

export interface SizedCell {
  readonly place: CellPlace;
  readonly fontSize: number;
}

/** The cells with a size of their own. */
export function sizedCells(props: TableProps): SizedCell[] {
  return rowsOf(props).flatMap(({ id: row }) =>
    Object.entries(props[`looks/${row}`] ?? {}).flatMap(([column, { fontSize: own }]) =>
      own === undefined || (props[`columns/${column}`] ?? null) === null
        ? []
        : [{ place: { row, column }, fontSize: own }],
    ),
  );
}

/** The cells of a row, or those of a column without its head. */
export function cellsOfLine(props: TableProps, line: TableLine, id: Id): CellPlace[] {
  if (line === 'rows') return columnsOf(props).map((column) => ({ row: id, column: column.id }));
  const rows = rowsOf(props);
  return (props.header ? rows.slice(1) : rows).map((row) => ({ row: row.id, column: id }));
}

/** What a new row or column takes over from the one ahead of it, or else behind it. Never the head's. */
export function looksOfNewLine(
  props: TableProps,
  line: TableLine,
  after: Id | null,
  newLine: Id,
): ChangedLooks {
  const lines = line === 'rows' ? rowsOf(props) : columnsOf(props);
  const at = lines.findIndex(({ id }) => id === after);
  const first = line === 'rows' && props.header ? 1 : 0;
  const model = lines[Math.max(at, first)];
  if (model === undefined) return {};
  const others = line === 'rows' ? columnsOf(props) : rowsOf(props);
  const placeIn = (own: Id, other: Id): CellPlace =>
    line === 'rows' ? { row: own, column: other } : { row: other, column: own };
  const looks = others
    .map(({ id }): [CellPlace, CellLook] => [
      placeIn(newLine, id),
      lookOf(props, placeIn(model.id, id)),
    ])
    .filter(([, look]) => Object.keys(look).length > 0);
  return withLooks(props, looks);
}

/** The looks that go with a removed row or column. */
export function looksWithoutLine(props: TableProps, line: TableLine, id: Id): ChangedLooks {
  const name = `looks/${id}` as const;
  if (line === 'rows') return (props[name] ?? null) === null ? {} : { [name]: null };
  return withLooks(
    props,
    rowsOf(props).map((row) => [{ row: row.id, column: id }, {}]),
  );
}

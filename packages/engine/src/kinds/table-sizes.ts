import {
  columnsOf,
  rowsOf,
  type ObjectOf,
  type TableColumn,
  type TableProps,
  type TableRow,
} from '@zukumi/model';
import type { SizeOf } from './kind-view.ts';
import { gridOf } from './table.ts';

/** All rows in these heights, from top to bottom. */
export function withHeights(
  props: TableProps,
  heights: readonly number[],
): Record<`rows/${string}`, TableRow> {
  const rows: Record<`rows/${string}`, TableRow> = {};
  for (const [index, { id, value }] of rowsOf(props).entries()) {
    rows[`rows/${id}`] = { ...value, height: heights[index] ?? value.height };
  }
  return rows;
}

/** All columns in these widths, the first one first. */
export function withWidths(
  props: TableProps,
  widths: readonly number[],
): Record<`columns/${string}`, TableColumn> {
  const columns: Record<`columns/${string}`, TableColumn> = {};
  for (const [index, { id, value }] of columnsOf(props).entries()) {
    columns[`columns/${id}`] = { ...value, width: widths[index] ?? value.width };
  }
  return columns;
}

/** The table with every row as high as its texts have made it. */
export function withShownRows(table: ObjectOf<'table'>, sizeOf: SizeOf): ObjectOf<'table'> {
  const { props } = table;
  const heights = gridOf(table, { sizeOf }).rows.map(({ size }) => size);
  return { ...table, props: { ...props, ...withHeights(props, heights) } };
}

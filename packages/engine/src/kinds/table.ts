import { tokens } from '@zukumi/design';
import {
  cellField,
  columnsOf,
  fromTheLeft,
  rowsOf,
  type Direction,
  type ObjectOf,
  type Rect,
  type TableProps,
} from '@zukumi/model';
import { cellFontSize } from '@zukumi/model/tables';
import { contains, grow } from '../geometry.ts';
import { sizeForCharacters } from '../text/index.ts';
import type { DrawItem, PathCommand } from './draw-item.ts';
import type { KindView, LineSurroundings, SizeOf } from './kind-view.ts';
import { rectanglePath, roundedPath } from './paths.ts';

const MEASURES = {
  compact: { padding: { x: 8, y: 8 }, radius: 0 },
  regular: { padding: { x: 16, y: 12 }, radius: tokens.rounded.md },
} as const;
/** Tables without any row or column can come about while several people work on them. */
const LEAST_SIDE = 16;

interface Track {
  readonly id: string;
  readonly start: number;
  readonly size: number;
}

/** Where the rows and columns of a table lie. The first ones come first, wherever they stand. */
export interface TableGrid {
  /** Side of the first column. */
  readonly direction: Direction;
  readonly rows: readonly Track[];
  readonly columns: readonly Track[];
  readonly width: number;
  readonly height: number;
}

/** The last grid for each way of measuring. A table asks for it once for every cell. */
const known = new WeakMap<SizeOf, { readonly props: TableProps; readonly grid: TableGrid }>();

/** Rows grow until all of their texts have room. */
export function gridOf(
  { props }: ObjectOf<'table'>,
  { sizeOf, direction = 'ltr' }: LineSurroundings,
): TableGrid {
  const before = known.get(sizeOf);
  if (before?.props === props && before.grid.direction === direction) return before.grid;
  const grid = calculateGrid(props, sizeOf, direction);
  known.set(sizeOf, { props, grid });
  return grid;
}

function calculateGrid(props: TableProps, sizeOf: SizeOf, direction: Direction): TableGrid {
  const { padding } = MEASURES[props.density];
  const widths = columnsOf(props).map(({ id, value }) => ({ id, size: value.width }));
  const placed = tracksOf(fromTheLeft(widths, direction));
  const columns = fromTheLeft(placed, direction);
  const rows = tracksOf(
    rowsOf(props).map(({ id, value }) => {
      const heights = columns.map((column) => sizeOf(cellField(id, column.id)).height);
      return { id, size: Math.max(value.height, ...heights.map((each) => each + 2 * padding.y)) };
    }),
  );
  return { direction, rows, columns, width: endOf(placed), height: endOf(rows) };
}

function tracksOf(sizes: readonly { readonly id: string; readonly size: number }[]): Track[] {
  let start = 0;
  return sizes.map(({ id, size }) => {
    const track = { id, start, size };
    start += size;
    return track;
  });
}

function endOf(tracks: readonly Track[]): number {
  const last = tracks.at(-1);
  return last === undefined ? LEAST_SIDE : last.start + last.size;
}

/** How wide a column has to be for all of its texts, 0 if there are none. */
export function widthForTexts({ props }: ObjectOf<'table'>, widths: readonly number[]): number {
  const widest = Math.max(0, ...widths);
  return widest === 0 ? 0 : Math.ceil(widest + 2 * MEASURES[props.density].padding.x);
}

const shareAbove: Readonly<Record<TableProps['verticalAlign'], number>> = {
  top: 0,
  middle: 0.5,
  bottom: 1,
};

/** Where a text of this height begins within its row. */
function topOfText(row: Track, height: number, { density, verticalAlign }: TableProps): number {
  const { padding } = MEASURES[density];
  const free = Math.max(0, row.size - 2 * padding.y - height);
  return row.start + padding.y + free * shareAbove[verticalAlign];
}

export const tableView: KindView<'table'> = {
  textBox({ props, ...object }, field, ...[, surroundings]) {
    const { sizeOf } = surroundings;
    const { rows, columns } = gridOf({ ...object, props }, surroundings);
    const [, row = '', column = ''] = field.split('/');
    const { padding } = MEASURES[props.density];
    const { start: x, size } = columns.find(({ id }) => id === column) ?? { start: 0, size: 0 };
    const track = rows.find(({ id }) => id === row) ?? { id: '', start: 0, size: 0 };
    return {
      x: x + padding.x,
      y: topOfText(track, sizeOf(field).height, props),
      scale: 1,
      width: Math.max(1, size - 2 * padding.x),
      height: null,
      align: props.align,
      attempts: sizeForCharacters(cellFontSize(props, { row, column })),
      color: 'ink',
      growsTo: null,
    };
  },

  measure(object, sizeOf) {
    const { width, height } = gridOf(object, { sizeOf });
    return { width, height };
  },

  draw(object, context) {
    const { rows, columns, width, height } = gridOf(object, context);
    const [head] = rows;
    const area = { x: 0, y: 0, width, height };
    const { padding, radius } = MEASURES[object.props.density];
    const headHeight = object.props.header ? (head?.size ?? 0) : 0;
    const texts = rows.flatMap((row) =>
      columns.flatMap((column): DrawItem[] => {
        const field = cellField(row.id, column.id);
        const text = context.text(field);
        if (text === null || text.layout.width === 0) return [];
        const y = topOfText(row, context.sizeOf(field).height, object.props);
        const place = { x: column.start + padding.x, y, scale: 1 };
        return [{ type: 'text', text, color: 'ink', ...place }];
      }),
    );
    return [
      ...sheetOf(area, headHeight, radius),
      {
        type: 'path',
        path: linesBetween(rows, columns, area),
        fill: null,
        stroke: { color: 'line', width: 1, style: 'solid' },
      },
      {
        type: 'path',
        path: outlineOf(area, radius),
        fill: null,
        stroke: { color: 'frame-line', width: 1, style: 'solid' },
      },
      ...texts,
    ];
  },

  hit(object, point, tolerance, placement) {
    const { rows, columns, width, height } = gridOf(object, placement);
    if (!contains(grow({ x: 0, y: 0, width, height }, tolerance), point)) return null;
    const isAt =
      (place: number) =>
      ({ start, size }: Track): boolean =>
        place >= start && place < start + size;
    const [row, column] = [rows.find(isAt(point.y)), columns.find(isAt(point.x))];
    if (row === undefined || column === undefined) return { type: 'body' };
    return { type: 'body', field: cellField(row.id, column.id) };
  },

  opacity: () => 1,
};

/** A sheet with a darker head. Only the outer corners are round. */
function sheetOf(area: Rect, headHeight: number, radius: number): DrawItem[] {
  if (headHeight === 0) return [filled(area, 'raised', radius)];
  const body = { ...area, y: headHeight, height: area.height - headHeight };
  if (body.height <= 0) return [filled(area, 'sunken', radius)];
  return [
    filled(area, 'sunken', radius),
    filled({ ...body, height: Math.max(0, body.height - radius) }, 'raised', 0),
    filled(body, 'raised', radius),
  ];
}

function filled(rect: Rect, fill: 'raised' | 'sunken', radius: number): DrawItem {
  return { type: 'path', path: outlineOf(rect, radius), fill, stroke: null };
}

function outlineOf(rect: Rect, radius: number): PathCommand[] {
  return radius === 0 ? rectanglePath(rect) : roundedPath(rect, radius);
}

function linesBetween(
  rows: readonly Track[],
  columns: readonly Track[],
  { width, height }: Rect,
): PathCommand[] {
  const isInside = ({ start }: Track): boolean => start > 0;
  return [
    ...rows.filter(isInside).flatMap(({ start }): PathCommand[] => [
      ['M', 0, start],
      ['L', width, start],
    ]),
    ...columns.filter(isInside).flatMap(({ start }): PathCommand[] => [
      ['M', start, 0],
      ['L', start, height],
    ]),
  ];
}

import {
  cellField,
  changedObject,
  columnsOf,
  columnTitleField,
  entriesOf,
  kanbanColumn,
  kanbanColumnsOf,
  lanePlaces,
  lanesChange,
  lanesOf,
  leastKanbanColumn,
  leastLaneLength,
  leastLaneSize,
  leastTableCell,
  orderBetween,
  rowsOf,
  withLanesStep,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Point,
  type Rect,
} from '@zukumi/model';
import type { Size } from '../geometry.ts';
import { widthForCard } from '../kinds/card.ts';
import type { DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import { kanbanLayoutOf, widthForColumn } from '../kinds/kanban.ts';
import type { SizeOf } from '../kinds/kind-view.ts';
import { laneTitles } from '../kinds/lanes.ts';
import { ellipsePath, roundedPath } from '../kinds/paths.ts';
import { gridOf, widthForTexts } from '../kinds/table.ts';
import type { LineName } from '../contract.ts';
import type { Mark } from '../render/encode.ts';
import type { FoundGrip, LineGrip, LineKind } from '../tools/tool.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { Acting } from './acting.ts';
import { isLined, type Lined } from './lined.ts';
import { guideMark } from './marks.ts';
import type { Change } from './previews.ts';

/** From the beginning of the lane, in front of its title. */
const LANE_GRIP_DISTANCE = 12;
/** CSS pixels. Lanes that are too narrow to hit one of several grips have none. */
const LEAST_LANE = 40;
const LEAST_LINE = 24;
/** How far beside a line it can still be taken, as a share of how far handles reach. */
const LINE_REACH = 0.5;
/** CSS pixels. */
const LINE_SIGN = 3;
/** Longer texts break, so that a whole paragraph does not make a column endless. */
const WIDEST_FITTED = 600;
/** CSS pixels. */
const ORDER_GRIP = { long: 20, short: 10, dot: 2.5, step: 5, line: 1.5 };

interface Line {
  readonly id: Id;
  /** Along the axis, from the corner of the object. */
  readonly start: number;
  readonly size: number;
}

/** Everything that follows one after the other along an axis. */
interface Lines {
  readonly kind: LineKind;
  readonly axis: 'x' | 'y';
  readonly lines: readonly Line[];
  /** Across the axis, where the lines begin. */
  readonly from: number;
}

interface PlacedLineGrip {
  readonly grip: LineGrip;
  /** On the board. */
  readonly at: Point;
}

function linesOf(object: Lined, sizeOf: SizeOf): Lines[] {
  switch (object.kind) {
    case 'lanes': {
      const axis = object.props.direction === 'rows' ? 'y' : 'x';
      return [{ kind: 'lanes', axis, lines: lanePlaces(object.props), from: 0 }];
    }
    case 'table': {
      const { rows, columns } = gridOf(object, sizeOf);
      return [
        { kind: 'columns', axis: 'x', lines: columns, from: 0 },
        { kind: 'rows', axis: 'y', lines: rows, from: 0 },
      ];
    }
    case 'kanban': {
      const { columns, top } = kanbanLayoutOf(object, sizeOf);
      const { gap } = kanbanColumn[object.props.density];
      // Each column ends in the middle of the gap behind it.
      const lines = columns.map(({ id, x, width }) => ({
        id,
        start: x - gap / 2,
        size: width + gap,
      }));
      return [{ kind: 'columns', axis: 'x', lines, from: top }];
    }
  }
}

/** What shows where rows, columns and lanes can be taken. */
export function gripsOfLines(object: Lined, zoom: number, sizeOf: SizeOf): PlacedLineGrip[] {
  const { x, y } = object.props;
  const grips =
    object.kind === 'lanes'
      ? laneGripsOf(object, LEAST_LANE / zoom)
      : linesOf(object, sizeOf).flatMap((lines) => orderGripsOf(lines, LEAST_LINE / zoom));
  return grips.map(({ grip, at }) => ({ grip, at: { x: x + at.x, y: y + at.y } }));
}

/** At the edge where the lines begin, in the middle of each one. */
function orderGripsOf({ kind, axis, lines, from }: Lines, least: number): PlacedLineGrip[] {
  if (lines.length < 2) return [];
  return lines
    .filter(({ size }) => size >= least)
    .map(({ id, start, size }) => {
      const middle = start + size / 2;
      const at = axis === 'x' ? { x: middle, y: from } : { x: from, y: middle };
      return { grip: `order/${kind}/${id}`, at };
    });
}

/**
 * At the end of each title to change the size of a lane, in front of the title to bring it to
 * another place, and at the end of all lanes to change their length.
 */
function laneGripsOf(lanes: ObjectOf<'lanes'>, least: number): PlacedLineGrip[] {
  const { direction, length } = lanes.props;
  const areas = laneTitles(lanes);
  const isRows = direction === 'rows';
  const grips = areas
    .filter((area) => (isRows ? area.height : area.width) >= least)
    .flatMap((area): PlacedLineGrip[] => {
      const [middleX, middleY] = [area.x + area.width / 2, area.y + area.height / 2];
      const end = isRows
        ? { x: middleX, y: area.y + area.height }
        : { x: area.x + area.width, y: middleY };
      const front = { x: area.x + LANE_GRIP_DISTANCE, y: middleY };
      return [
        { grip: `size/lanes/${area.id}`, at: end },
        ...(areas.length < 2 ? [] : [{ grip: `order/lanes/${area.id}` as const, at: front }]),
      ];
    });
  const across = lanePlaces(lanes.props).reduce((sum, { size }) => sum + size, 0);
  const end = isRows ? { x: length, y: across / 2 } : { x: across / 2, y: length };
  return [...grips, { grip: 'length', at: end }];
}

/**
 * The row or column that ends at a point on the board. Its line can be taken anywhere, so it needs
 * no mark. Small ones leave room to hit what is in them.
 */
export function lineEndAt(
  object: Lined,
  point: Point,
  {
    reach,
    zoom,
    box: { width, height },
  }: { readonly reach: number; readonly zoom: number; readonly box: Size },
  sizeOf: SizeOf,
): LineGrip | null {
  if (object.kind === 'lanes') return null;
  const at = { x: point.x - object.props.x, y: point.y - object.props.y };
  const within = (reach * LINE_REACH) / zoom;
  let nearest: LineGrip | null = null;
  let distance = Infinity;
  for (const { kind, axis, lines, from } of linesOf(object, sizeOf)) {
    const [along, across, most] = axis === 'x' ? [at.x, at.y, height] : [at.y, at.x, width];
    if (across < from || across > most) continue;
    for (const { id, start, size } of lines) {
      const away = Math.abs(along - start - size);
      if (away > Math.min(within, size / 4) || away >= distance) continue;
      distance = away;
      nearest = `size/${kind}/${id}`;
    }
  }
  return nearest;
}

export function isOrderGrip(grip: string): boolean {
  return grip.startsWith('order/');
}

/** Along which axis a grip is dragged. */
export function axisOf(object: Lined, grip: LineGrip): 'x' | 'y' {
  if (object.kind !== 'lanes') return partsOf(grip).kind === 'rows' ? 'y' : 'x';
  const isRows = object.props.direction === 'rows';
  return isRows === (grip === 'length') ? 'x' : 'y';
}

function partsOf(grip: LineGrip): { readonly kind: string; readonly id: Id } {
  const [, kind = '', ...rest] = grip.split('/');
  return { kind, id: rest.join('/') };
}

const unchanged: Change = (before) => before;

/** What a person changes by dragging a grip this far. */
export function lineDragged(object: Lined, grip: LineGrip, by: Point, sizeOf: SizeOf): Change {
  const way = by[axisOf(object, grip)];
  if (way === 0) return unchanged;
  if (object.kind === 'lanes' && grip === 'length') {
    const length = Math.max(leastLaneLength, Math.round(object.props.length + way));
    return (before) => (before.kind === 'lanes' ? changedObject(before, { length }) : before);
  }
  const { kind, id } = partsOf(grip);
  const found = linesOf(object, sizeOf).find((lines) => lines.kind === kind);
  const line = found?.lines.find((each) => each.id === id);
  if (found === undefined || line === undefined) return unchanged;
  if (!isOrderGrip(grip)) {
    const gap = object.kind === 'kanban' ? kanbanColumn[object.props.density].gap : 0;
    return lineResized(object, grip, line.size - gap + way);
  }
  const rank = rankAfter(object, found, line, way);
  return rank === null ? unchanged : entryChange(object, grip, { rank });
}

/** The change that gives a row, a column or a lane this size, or the least one it may have. */
export function lineResized(object: Lined, grip: LineGrip, size: number): Change {
  const least = leastSizeOf(object, partsOf(grip).kind);
  return entryChange(object, grip, { size: Math.max(least, Math.round(size)) });
}

function leastSizeOf(object: Lined, kind: string): number {
  if (object.kind === 'lanes') return leastLaneSize;
  if (object.kind === 'kanban') return leastKanbanColumn;
  return kind === 'rows' ? leastTableCell.height : leastTableCell.width;
}

/** What tells how much room the content of a row or a column needs. */
export interface Content {
  /** How wide a text is without any break. */
  wholeWidthOf: (object: BoardObject, field: string) => number;
  cardsIn: (kanban: Id) => readonly ObjectOf<'card'>[];
}

/** The change that makes a row or a column as large as its content. None without any content. */
export function lineFitted(object: Lined, grip: LineGrip, content: Content): Change {
  const { kind, id } = partsOf(grip);
  if (object.kind === 'lanes') return unchanged;
  // Rows are never lower than their texts.
  if (kind === 'rows') return lineResized(object, grip, 0);
  const width =
    object.kind === 'kanban'
      ? widthForColumn(object, id, content.cardsIn(object.id), {
          title: content.wholeWidthOf(object, columnTitleField(id)),
          card: (card) =>
            widthForCard(
              card,
              content.wholeWidthOf(card, 'text'),
              content.wholeWidthOf(card, 'description'),
            ),
        })
      : widthForTexts(
          object,
          rowsOf(object.props).map((row) => content.wholeWidthOf(object, cellField(row.id, id))),
        );
  return width === 0 ? unchanged : lineResized(object, grip, Math.min(width, WIDEST_FITTED));
}

/** The change of an object together with those of everything that lies in its lanes. */
export function withMoved(
  object: Lined,
  change: Change,
  objects: DocumentView,
  height: (id: Id) => number | undefined,
): ReadonlyMap<Id, Change> {
  const after = change(object);
  if (after.kind !== 'lanes' || object.kind !== 'lanes') return new Map([[object.id, change]]);
  const steps = lanesChange(object, after.props, objects, height);
  const moving = [...steps].filter(([id]) => id !== object.id);
  return new Map([
    [object.id, change],
    ...moving.map(([id, step]): [Id, Change] => [id, (before) => withLanesStep(before, step)]),
  ]);
}

interface EntryChange {
  readonly rank?: string;
  readonly size?: number;
}

/** Another place or size for one row, column or lane. Each kind keeps the size by a name of its own. */
function entryChange(object: Lined, grip: LineGrip, change: EntryChange): Change {
  const { kind, id } = partsOf(grip);
  if (object.kind === 'lanes') return laneChange(object, id, change);
  if (object.kind === 'table' && kind === 'rows') return rowChange(object, id, change);
  return columnChange(object, id, change);
}

function laneChange({ props }: ObjectOf<'lanes'>, id: Id, { rank, size }: EntryChange): Change {
  const lane = entryOf(lanesOf(props), id);
  if (lane === undefined) return unchanged;
  const next: Readonly<Record<`lanes/${string}`, typeof lane>> = {
    [`lanes/${id}`]: { ...lane, rank: rank ?? lane.rank, size: size ?? lane.size },
  };
  return (before) => (before.kind === 'lanes' ? changedObject(before, next) : before);
}

function rowChange({ props }: ObjectOf<'table'>, id: Id, { rank, size }: EntryChange): Change {
  const row = entryOf(rowsOf(props), id);
  if (row === undefined) return unchanged;
  const next: Readonly<Record<`rows/${string}`, typeof row>> = {
    [`rows/${id}`]: { ...row, rank: rank ?? row.rank, height: size ?? row.height },
  };
  return (before) => (before.kind === 'table' ? changedObject(before, next) : before);
}

function columnChange(
  object: Exclude<Lined, ObjectOf<'lanes'>>,
  id: Id,
  { rank, size }: EntryChange,
): Change {
  const columns = object.kind === 'table' ? columnsOf(object.props) : kanbanColumnsOf(object.props);
  const column = entryOf(columns, id);
  if (column === undefined) return unchanged;
  const next: Readonly<Record<`columns/${string}`, typeof column>> = {
    [`columns/${id}`]: { ...column, rank: rank ?? column.rank, width: size ?? column.width },
  };
  return (before) =>
    before.kind === 'table' || before.kind === 'kanban' ? changedObject(before, next) : before;
}

function entryOf<Value>(
  entries: readonly { readonly id: Id; readonly value: Value }[],
  id: Id,
): Value | undefined {
  return entries.find((entry) => entry.id === id)?.value;
}

/** It changes places with another one once it covers half of it. Null if it stays. */
function rankAfter({ props }: Lined, { kind, lines }: Lines, own: Line, by: number): string | null {
  const front = (by > 0 ? own.start + own.size : own.start) + by;
  const others = lines.filter((line) => line !== own);
  const passed = others.filter(({ start, size }) => start + size / 2 < front).length;
  if (passed === lines.indexOf(own)) return null;
  const ranks = entriesOf(props, kind)
    .filter(({ id }) => id !== own.id)
    .map(({ value }) => value.rank);
  return orderBetween(ranks[passed - 1] ?? null, ranks[passed] ?? null);
}

/** The line at a point of the screen, together with what it belongs to. */
export function lineGripAt(
  { scene, viewport: { camera } }: Pick<Acting, 'scene' | 'viewport'>,
  entry: SceneObject,
  point: Point,
  tolerance: number,
): FoundGrip | null {
  const { object, box } = entry;
  if (!isLined(object)) return null;
  const reach = { reach: tolerance, zoom: camera.view.zoom, box };
  const line = lineEndAt(object, camera.toBoard(point), reach, scene.sizesOf(entry));
  return line === null ? null : { object: object.id, grip: line };
}

/** All of a row or a column, on the board. */
function areaOfLine(table: ObjectOf<'table'>, line: LineName, sizeOf: SizeOf): Rect | undefined {
  const { rows, columns, width, height } = gridOf(table, sizeOf);
  const { x, y } = table.props;
  const isThis = ({ id }: Line): boolean => line.endsWith(`/${id}`);
  const row = line.startsWith('rows/') ? rows.find(isThis) : undefined;
  if (row !== undefined) return { x, y: y + row.start, width, height: row.size };
  const column = line.startsWith('columns/') ? columns.find(isThis) : undefined;
  if (column === undefined) return undefined;
  return { x: x + column.start, y, width: column.size, height };
}

/** The chosen row or column of the selected object, and the line below the pointer. */
export function lineMarks(
  scene: Pick<SceneView, 'sizesOf'>,
  selected: SceneObject | null,
  chosen: LineName | null,
  below: { readonly entry: SceneObject | null; readonly grip: LineGrip | null },
): Mark[] {
  const marks: Mark[] = [];
  if (selected?.object.kind === 'table' && chosen !== null) {
    const rect = areaOfLine(selected.object, chosen, scene.sizesOf(selected));
    if (rect !== undefined) marks.push({ type: 'area', rect });
  }
  if (below.entry?.object.kind === 'table' && below.grip !== null) {
    const sign = lineSign(below.entry.object, below.grip, scene.sizesOf(below.entry));
    if (sign !== undefined) marks.push(sign);
  }
  return marks;
}

/** Along the whole line that would be dragged. */
function lineSign(table: ObjectOf<'table'>, grip: LineGrip, sizeOf: SizeOf): Mark | undefined {
  const { kind, id } = partsOf(grip);
  if (!grip.startsWith('size/') || (kind !== 'rows' && kind !== 'columns')) return undefined;
  const area = areaOfLine(table, `${kind}/${id}`, sizeOf);
  if (area === undefined) return undefined;
  const { x, y, width, height } = area;
  return kind === 'rows'
    ? guideMark('y', y + height, [x, x + width], LINE_SIGN)
    : guideMark('x', x + width, [y, y + height], LINE_SIGN);
}

/** What the rows and columns of a table are taken by. */
export function orderGripMarks({ object }: SceneObject, zoom: number, sizeOf: SizeOf): Mark[] {
  if (!isLined(object)) return [];
  return gripsOfLines(object, zoom, sizeOf)
    .filter(({ grip }) => isOrderGrip(grip))
    .map(({ grip, at }) => orderGripMark(at, axisOf(object, grip), zoom));
}

/** Longer than wide and with three dots, so that nobody takes it for a connection point. */
export function orderGripMark(at: Point, axis: 'x' | 'y', zoom: number): Mark {
  // In sizes of the board, because outlines take only turns and places from the matrix.
  const [long, short] = [ORDER_GRIP.long / zoom, ORDER_GRIP.short / zoom];
  const [dot, step] = [ORDER_GRIP.dot / zoom, ORDER_GRIP.step / zoom];
  const [width, height] = axis === 'x' ? [long, short] : [short, long];
  const body = { x: -width / 2, y: -height / 2, width, height };
  const dots = [-step, 0, step].map((along): DrawItem => {
    const middle = axis === 'x' ? { x: along, y: 0 } : { x: 0, y: along };
    const rect = { x: middle.x - dot / 2, y: middle.y - dot / 2, width: dot, height: dot };
    return { type: 'path', path: ellipsePath(rect), fill: 'selection', stroke: null };
  });
  const group: DrawGroup = {
    object: 'grip',
    matrix: [1, 0, 0, 1, at.x, at.y],
    bounds: {
      x: at.x - width / 2,
      y: at.y - height / 2,
      width,
      height,
    },
    opacity: 1,
    items: [
      {
        type: 'path',
        path: roundedPath(body, short / 2),
        fill: 'canvas',
        stroke: { color: 'selection', width: ORDER_GRIP.line / zoom, style: 'solid' },
      },
      ...dots,
    ],
  };
  return { type: 'drawing', group };
}

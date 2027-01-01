import {
  cellField,
  changedObject,
  columnsOf,
  columnTitleField,
  entriesOf,
  kanbanColumn,
  kanbanColumnsOf,
  keepingFirstColumn,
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
} from '@zukumi/model';
import type { Size } from '../geometry.ts';
import { widthForCard } from '../kinds/card.ts';
import { kanbanLayoutOf, widthForColumn } from '../kinds/kanban.ts';
import type { LineSurroundings } from '../kinds/kind-view.ts';
import { laneTitles } from '../kinds/lanes.ts';
import { gridOf, widthForTexts } from '../kinds/table.ts';
import type { FoundGrip, LineGrip, LineKind } from '../tools/tool.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { Acting } from './acting.ts';
import { isLined, type Lined } from './lined.ts';
import type { Change } from './previews.ts';

/** From the beginning of the lane, in front of its title. */
const LANE_GRIP_DISTANCE = 12;
/** CSS pixels. Lanes that are too narrow to hit one of several grips have none. */
const LEAST_LANE = 40;
const LEAST_LINE = 24;
/** How far beside a line it can still be taken, as a share of how far handles reach. */
const LINE_REACH = 0.5;
/** Longer texts break, so that a whole paragraph does not make a column endless. */
const WIDEST_FITTED = 600;

export interface Line {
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
  /** Whether each line lies in front of the one before it along the axis. */
  readonly isReversed: boolean;
}

interface PlacedLineGrip {
  readonly grip: LineGrip;
  /** On the board. */
  readonly at: Point;
}

function linesOf(object: Lined, surroundings: LineSurroundings): Lines[] {
  const isReversed = surroundings.direction === 'rtl';
  switch (object.kind) {
    case 'lanes': {
      const axis = object.props.direction === 'rows' ? 'y' : 'x';
      return [{ kind: 'lanes', axis, lines: lanePlaces(object.props), from: 0, isReversed: false }];
    }
    case 'table': {
      const { rows, columns } = gridOf(object, surroundings);
      return [
        { kind: 'columns', axis: 'x', lines: columns, from: 0, isReversed },
        { kind: 'rows', axis: 'y', lines: rows, from: 0, isReversed: false },
      ];
    }
    case 'kanban': {
      const { columns, top } = kanbanLayoutOf(object, surroundings);
      const { gap } = kanbanColumn[object.props.density];
      // Each column ends in the middle of the gap behind it.
      const lines = columns.map(({ id, x, width }) => ({
        id,
        start: x - gap / 2,
        size: width + gap,
      }));
      return [{ kind: 'columns', axis: 'x', lines, from: top, isReversed }];
    }
  }
}

/** What shows where rows, columns and lanes can be taken. */
export function gripsOfLines(
  object: Lined,
  zoom: number,
  surroundings: LineSurroundings,
): PlacedLineGrip[] {
  const { x, y } = object.props;
  const grips =
    object.kind === 'lanes'
      ? laneGripsOf(object, LEAST_LANE / zoom)
      : linesOf(object, surroundings).flatMap((lines) => orderGripsOf(lines, LEAST_LINE / zoom));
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
  surroundings: LineSurroundings,
): LineGrip | null {
  if (object.kind === 'lanes') return null;
  const at = { x: point.x - object.props.x, y: point.y - object.props.y };
  const within = (reach * LINE_REACH) / zoom;
  let nearest: LineGrip | null = null;
  let distance = Infinity;
  for (const { kind, axis, lines, from, isReversed } of linesOf(object, surroundings)) {
    const [along, across, most] = axis === 'x' ? [at.x, at.y, height] : [at.y, at.x, width];
    if (across < from || across > most) continue;
    for (const { id, start, size } of lines) {
      const away = Math.abs(along - (isReversed ? start : start + size));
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

export function partsOf(grip: LineGrip): { readonly kind: string; readonly id: Id } {
  const [, kind = '', ...rest] = grip.split('/');
  return { kind, id: rest.join('/') };
}

const unchanged: Change = (before) => before;

/** What a person changes by dragging a grip this far. */
export function lineDragged(
  object: Lined,
  grip: LineGrip,
  by: Point,
  surroundings: LineSurroundings,
): Change {
  const way = by[axisOf(object, grip)];
  if (way === 0) return unchanged;
  if (object.kind === 'lanes' && grip === 'length') {
    const length = Math.max(leastLaneLength, Math.round(object.props.length + way));
    return (before) => (before.kind === 'lanes' ? changedObject(before, { length }) : before);
  }
  const { kind, id } = partsOf(grip);
  const found = linesOf(object, surroundings).find((lines) => lines.kind === kind);
  const line = found?.lines.find((each) => each.id === id);
  if (found === undefined || line === undefined) return unchanged;
  if (!isOrderGrip(grip)) {
    const wider = found.isReversed ? -way : way;
    return lineResized(object, grip, line.size - gapBehind(object) + wider, surroundings);
  }
  const rank = rankAfter(object, found, line, way);
  return rank === null ? unchanged : entryChange(object, grip, { rank });
}

function gapBehind(object: Lined): number {
  return object.kind === 'kanban' ? kanbanColumn[object.props.density].gap : 0;
}

/** The change that gives a row, a column or a lane this size, or the least one it may have. */
export function lineResized(
  object: Lined,
  grip: LineGrip,
  size: number,
  { direction = 'ltr' }: Pick<LineSurroundings, 'direction'>,
): Change {
  const least = leastSizeOf(object, partsOf(grip).kind);
  const change = entryChange(object, grip, { size: Math.max(least, Math.round(size)) });
  return (before) => {
    const after = change(before);
    return changedObject(after, keepingFirstColumn(before, after, direction));
  };
}

function leastSizeOf(object: Lined, kind: string): number {
  if (object.kind === 'lanes') return leastLaneSize;
  if (object.kind === 'kanban') return leastKanbanColumn;
  return kind === 'rows' ? leastTableCell.height : leastTableCell.width;
}

/** What tells how much room the content of a row or a column needs. */
export interface Content extends Pick<LineSurroundings, 'direction'> {
  /** How wide a text is without any break. */
  wholeWidthOf: (object: BoardObject, field: string) => number;
  cardsIn: (kanban: Id) => readonly ObjectOf<'card'>[];
}

/** The change that makes a row or a column as large as its content. None without any content. */
export function lineFitted(object: Lined, grip: LineGrip, content: Content): Change {
  const { kind, id } = partsOf(grip);
  if (object.kind === 'lanes') return unchanged;
  // Rows are never lower than their texts.
  if (kind === 'rows') return lineResized(object, grip, 0, content);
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
  return width === 0
    ? unchanged
    : lineResized(object, grip, Math.min(width, WIDEST_FITTED), content);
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
function rankAfter(
  { props }: Lined,
  { kind, lines, isReversed }: Lines,
  own: Line,
  by: number,
): string | null {
  const front = (by > 0 ? own.start + own.size : own.start) + by;
  const others = lines.filter((line) => line !== own);
  const isPassed = ({ start, size }: Line): boolean =>
    isReversed ? start + size / 2 > front : start + size / 2 < front;
  const passed = others.filter(isPassed).length;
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
  const line = lineEndAt(object, camera.toBoard(point), reach, scene.surroundingsOf(entry));
  return line === null ? null : { object: object.id, grip: line };
}

import type { ObjectOf, Point, Rect } from '@zukumi/model';
import type { LineName } from '../contract.ts';
import type { DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import type { LineSurroundings } from '../kinds/kind-view.ts';
import { ellipsePath, roundedPath } from '../kinds/paths.ts';
import { gridOf } from '../kinds/table.ts';
import type { Mark } from '../render/encode.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { LineGrip } from '../tools/tool.ts';
import { axisOf, gripsOfLines, isOrderGrip, partsOf, type Line } from './line-grips.ts';
import { isLined } from './lined.ts';
import { guideMark } from './marks.ts';

/** CSS pixels. */
const LINE_SIGN = 3;
const ORDER_GRIP = { long: 20, short: 10, dot: 2.5, step: 5, line: 1.5 };

/** All of a row or a column, on the board. */
function areaOfLine(
  table: ObjectOf<'table'>,
  line: LineName,
  surroundings: LineSurroundings,
): Rect | undefined {
  const { rows, columns, width, height } = gridOf(table, surroundings);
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
  scene: Pick<SceneView, 'surroundingsOf'>,
  selected: SceneObject | null,
  chosen: LineName | null,
  below: { readonly entry: SceneObject | null; readonly grip: LineGrip | null },
): Mark[] {
  const marks: Mark[] = [];
  if (selected?.object.kind === 'table' && chosen !== null) {
    const rect = areaOfLine(selected.object, chosen, scene.surroundingsOf(selected));
    if (rect !== undefined) marks.push({ type: 'area', rect });
  }
  if (below.entry?.object.kind === 'table' && below.grip !== null) {
    const sign = lineSign(below.entry.object, below.grip, scene.surroundingsOf(below.entry));
    if (sign !== undefined) marks.push(sign);
  }
  return marks;
}

/** Along the whole line that would be dragged. */
function lineSign(
  table: ObjectOf<'table'>,
  grip: LineGrip,
  surroundings: LineSurroundings,
): Mark | undefined {
  const { kind, id } = partsOf(grip);
  if (!grip.startsWith('size/') || (kind !== 'rows' && kind !== 'columns')) return undefined;
  const area = areaOfLine(table, `${kind}/${id}`, surroundings);
  if (area === undefined) return undefined;
  const { x, y, width, height } = area;
  if (kind === 'rows') return guideMark('y', y + height, [x, x + width], LINE_SIGN);
  const end = surroundings.direction === 'rtl' ? x : x + width;
  return guideMark('x', end, [y, y + height], LINE_SIGN);
}

/** What the rows and columns of a table are taken by. */
export function orderGripMarks(
  { object }: SceneObject,
  zoom: number,
  surroundings: LineSurroundings,
): Mark[] {
  if (!isLined(object)) return [];
  return gripsOfLines(object, zoom, surroundings)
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

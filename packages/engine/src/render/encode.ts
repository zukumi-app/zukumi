import type { Point, Rect } from '@zukumi/model';
import { placedAt, transformed } from '../geometry.ts';
import { curlOf } from '../kinds/curl.ts';
import type {
  ColorName,
  DrawGroup,
  DrawItem,
  LaidOutText,
  Matrix,
  PathCommand,
  RibbonItem,
} from '../kinds/draw-item.ts';
import { form, type InstanceList } from './instances.ts';
import type { Palette } from './palette.ts';
import { type MeshPiece, pathMesh } from './path-mesh.ts';
import { pictureKey, type PictureItem } from './pictures.ts';
import type { TextTile } from './text-atlas.ts';

/** Something that belongs to working on the board, not to its content. */
export type Mark =
  /** A line around an object, at a distance. Its pixels stay the same at every zoom. */
  | {
      readonly type: 'frame';
      readonly rect: Rect;
      /** Radians, clockwise around the middle. */
      readonly turn: number;
      readonly color: ColorName;
      readonly width: number;
      readonly gap: number;
      /** Fills the gap. */
      readonly between: ColorName;
    }
  | {
      readonly type: 'handle';
      readonly at: Point;
      readonly size: number;
      readonly isRound: boolean;
      readonly turn: number;
      readonly fill: ColorName;
    }
  | { readonly type: 'area'; readonly rect: Rect }
  /** Something drawn once more on top of itself. */
  | { readonly type: 'drawing'; readonly group: DrawGroup };

export interface EncodeContext {
  readonly palette: Palette;
  readonly origin: Point;
  readonly tilesOf: (text: LaidOutText) => Iterable<TextTile>;
  /** How far the straight pieces of a curve may lie beside it, in board units. */
  readonly tolerance: number;
}

const strokeStyles = { solid: 0, dashed: 1, dotted: 2 } as const;
/** Height and strength of the bars that stand for text too small to read. */
const BAR_HEIGHT = 0.42;
const BAR_OPACITY = 0.4;
/** Where letters stand within their line, as a share of its height. */
const BASELINE = 0.76;
const AREA_OPACITY = 0.12;
const HANDLE_RADIUS = 2;
const NOWHERE: Point = { x: 0, y: 0 };
const SAME_PLACE = 1e-6;
/** Corners in their order, as shares of width and height. */
const RECTANGLE: readonly Point[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
const DIAMOND: readonly Point[] = [
  { x: 0.5, y: 0 },
  { x: 1, y: 0.5 },
  { x: 0.5, y: 1 },
  { x: 0, y: 0.5 },
];

/** Returns whether curves were cut into pieces, which then only suit this tolerance. */
export function encodeGroup(group: DrawGroup, list: InstanceList, context: EncodeContext): boolean {
  let hasPieces = false;
  for (const item of group.items) {
    if (item.type === 'paper') encodePaper(item, group, list, context);
    else if (item.type === 'text') encodeText(item, group, list, context);
    else if (item.type === 'ribbon') {
      encodeRibbon(item, group, list, context);
      hasPieces = true;
    } else if (item.type === 'image' || item.type === 'emoji') {
      encodePicture(item, group, list, context);
    } else if (encodePath(item, group, list, context)) hasPieces = true;
  }
  return hasPieces;
}

/** Turning keeps the size, so a rectangle turned with its object is one around another middle. */
function placeOn(
  { matrix }: Pick<DrawGroup, 'matrix'>,
  { x, y, width, height }: Rect,
): Rect & { readonly turn: number } {
  const middle = transformed(matrix, { x: x + width / 2, y: y + height / 2 });
  return {
    x: middle.x - width / 2,
    y: middle.y - height / 2,
    width,
    height,
    turn: Math.atan2(matrix[1], matrix[0]),
  };
}

function encodePaper(
  { width, height, scale, color }: Extract<DrawItem, { type: 'paper' }>,
  group: DrawGroup,
  list: InstanceList,
  { palette, origin }: EncodeContext,
): void {
  // It is always there, so that the look can change without encoding anything anew.
  const { left, right } = curlOf(group.object);
  list.add(
    {
      form: form.paper,
      values: [scale, left, right],
      ...placeOn(group, { ...NOWHERE, width, height }),
      opacity: group.opacity,
      fill: palette.packed(color),
    },
    origin,
  );
}

/** Returns whether the path was cut into pieces along its curves. */
function encodePath(
  { path, fill, stroke, opacity = 1 }: Extract<DrawItem, { type: 'path' }>,
  group: DrawGroup,
  list: InstanceList,
  context: EncodeContext,
): boolean {
  const { palette, origin, tolerance } = context;
  const look = {
    opacity: group.opacity * opacity,
    fill: fill === null ? 0 : palette.packed(fill),
    line: stroke === null ? 0 : palette.packed(stroke.color),
  };
  const known = simpleOutline(path);
  // The shader measures dashes along straight sides, so at round corners they would be bent.
  const hasBentDashes =
    known !== null && known.radius > 0 && (stroke?.style ?? 'solid') !== 'solid';
  if (known !== null && !hasBentDashes) {
    const style = strokeStyles[stroke?.style ?? 'solid'];
    list.add(
      {
        form: known.form,
        values: [stroke?.width ?? 0, style, known.radius],
        ...placeOn(group, known.rect),
        ...look,
      },
      origin,
    );
    return false;
  }
  for (const piece of pathMesh(path, { isFilled: fill !== null, stroke, tolerance })) {
    encodePiece(piece, group.matrix, look, list, origin);
  }
  return path.some(([kind]) => kind === 'C' || kind === 'Q');
}

function encodePiece(
  { form: name, numbers, width, period, phase }: MeshPiece,
  matrix: Matrix,
  look: { readonly opacity: number; readonly fill: number; readonly line: number },
  list: InstanceList,
  origin: Point,
): void {
  const [ax, ay, bx, by, cx, cy, dx, dy] = numbers;
  const place = (x: number, y: number): Point => {
    const at = transformed(matrix, { x, y });
    return { x: at.x - origin.x, y: at.y - origin.y };
  };
  const direction = (x: number, y: number): Point => ({
    x: matrix[0] * x + matrix[2] * y,
    y: matrix[1] * x + matrix[3] * y,
  });
  const [a, b] = [place(ax, ay), place(bx, by)];
  // The other two pairs of a line are directions instead of places.
  const second = name === 'line' ? direction : place;
  const [c, d] = [second(cx, cy), second(dx, dy)];
  list.add(
    {
      form: form[name],
      values: [width, period, 0],
      x: a.x,
      y: a.y,
      width: b.x,
      height: b.y,
      texture: [c.x, c.y, d.x, d.y],
      page: phase,
      ...look,
    },
    NOWHERE,
  );
}

const WHOLE = { x: 0, y: 0, width: 1, height: 1 };

/** Nobody sees the place of an emoji before it is there, that of an image shows as an area. */
function encodePicture(
  item: PictureItem,
  group: DrawGroup,
  list: InstanceList,
  { palette, origin }: EncodeContext,
): void {
  const [width, height] =
    item.type === 'image' ? [item.width, item.height] : [item.size, item.size];
  const crop = item.type === 'image' ? item.crop : WHOLE;
  list.beginRun({ picture: pictureKey(item) });
  list.add(
    {
      form: form.picture,
      ...placeOn(group, { ...NOWHERE, width, height }),
      texture: [crop.x, crop.y, crop.width, crop.height],
      opacity: group.opacity,
      fill: item.type === 'image' ? palette.packed('line') : 0,
    },
    origin,
  );
  list.beginRun('plain');
}

/** Points in a row that one piece of a ribbon can stand for. More would take long to check. */
const MOST_LEFT_OUT = 24;
/** Cosine of the sharpest turn at which two pieces still meet in a line. Sharper ones are round. */
const SHARPEST_JOINT = 0.5;

function encodeRibbon(
  item: RibbonItem,
  { matrix, opacity }: DrawGroup,
  list: InstanceList,
  { palette, origin, tolerance }: EncodeContext,
): void {
  const fill = palette.packed(item.color);
  const points = visiblePoints(item.points, tolerance);
  const places = points.map(({ x, y, half }) => {
    const at = transformed(matrix, { x, y });
    return { x: at.x - origin.x, y: at.y - origin.y, half };
  });
  // Where a marker lies twice looks like once, so its pieces can overlap with round ends.
  const joints = places.map((place, index) =>
    item.isMarker ? NOWHERE : jointOf(places[index - 1], place, places[index + 1]),
  );
  list.beginRun(item.isMarker ? 'marker' : 'plain');
  const [first] = places;
  const ends = places.length === 1 ? places : places.slice(1);
  ends.forEach((end, index) => {
    const start = places[index] ?? first ?? end;
    const [from, to] = [joints[index] ?? NOWHERE, joints[index + 1] ?? NOWHERE];
    list.add(
      {
        form: form.ribbon,
        values: [start.half, end.half, 0],
        x: start.x,
        y: start.y,
        width: end.x,
        height: end.y,
        texture: [from.x, from.y, to.x, to.y],
        opacity,
        fill,
      },
      NOWHERE,
    );
  });
  list.beginRun('plain');
}

interface RibbonPoint extends Point {
  readonly half: number;
}

/** The ends, and as few points between them as the tolerance allows, in place and in width. */
function visiblePoints(numbers: Float32Array, tolerance: number): RibbonPoint[] {
  const points = Array.from({ length: numbers.length / 3 }, (_, index): RibbonPoint => ({
    x: numbers[3 * index] ?? 0,
    y: numbers[3 * index + 1] ?? 0,
    half: numbers[3 * index + 2] ?? 0,
  }));
  const kept = points.slice(0, 1);
  let start = 0;
  for (let end = 2; end < points.length; end += 1) {
    const isLong = end - start > MOST_LEFT_OUT;
    if (!isLong && isAlmostStraight(points, start, end, tolerance)) continue;
    start = end - 1;
    kept.push(...points.slice(start, end));
  }
  return points.length > 1 ? [...kept, ...points.slice(-1)] : kept;
}

/** Whether everything between two points lies as close to the straight way as nobody can see. */
function isAlmostStraight(
  points: readonly RibbonPoint[],
  start: number,
  end: number,
  tolerance: number,
): boolean {
  const [from, to] = [points[start], points[end]];
  if (from === undefined || to === undefined) return false;
  const [x, y] = [to.x - from.x, to.y - from.y];
  const squared = x * x + y * y;
  for (let index = start + 1; index < end; index += 1) {
    const point = points[index];
    if (point === undefined) continue;
    const along = (point.x - from.x) * x + (point.y - from.y) * y;
    const share = squared === 0 ? 0 : Math.min(1, Math.max(0, along / squared));
    const distance = Math.hypot(from.x + x * share - point.x, from.y + y * share - point.y);
    const wider = Math.abs(from.half + (to.half - from.half) * share - point.half);
    if (distance > tolerance || wider > tolerance) return false;
  }
  return true;
}

/** Direction of the ribbon where two pieces meet, zero for round ends. */
function jointOf(before: Point | undefined, at: RibbonPoint, after: Point | undefined): Point {
  if (before === undefined || after === undefined) return NOWHERE;
  const [incoming, outgoing] = [directionOf(before, at), directionOf(at, after)];
  const cosine = incoming.x * outgoing.x + incoming.y * outgoing.y;
  if (cosine < SHARPEST_JOINT) return NOWHERE;
  // On the inner side the pieces are shorter. A cut beyond them would leave gaps in the edge.
  const missing = at.half * Math.sqrt((1 - cosine) / (1 + cosine));
  if (missing > Math.min(distanceOf(before, at), distanceOf(at, after))) return NOWHERE;
  return directionOf(NOWHERE, { x: incoming.x + outgoing.x, y: incoming.y + outgoing.y });
}

function distanceOf(from: Point, to: Point): number {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

function directionOf(from: Point, to: Point): Point {
  const length = distanceOf(from, to);
  return length === 0 ? NOWHERE : { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}

/** Bars and letters are both there. The zoom decides on the graphics card which of them shows. */
function encodeText(
  item: Extract<DrawItem, { type: 'text' }>,
  { matrix, opacity }: DrawGroup,
  list: InstanceList,
  { palette, origin, tilesOf }: EncodeContext,
): void {
  const { text, color, scale, isExtra = false } = item;
  const { fontSize, lineHeight, offsetTop, lines } = text.layout;
  const corner = { matrix: placedAt(matrix, item) };
  const size = fontSize * scale;
  const tiles = [...tilesOf(text)];
  lines.forEach((line, index) => {
    if (line.width === 0 || isExtra) return;
    const start = line.direction === 'rtl' ? text.boxWidth - line.inset - line.width : line.inset;
    list.add(
      {
        form: form.bar,
        values: [size, tiles.length === 0 ? 0 : 1, 0],
        ...placeOn(corner, {
          x: start * scale,
          y: (offsetTop + (index + BASELINE) * lineHeight - BAR_HEIGHT * fontSize) * scale,
          width: line.width * scale,
          height: BAR_HEIGHT * size,
        }),
        opacity,
        fill: palette.packed(color, BAR_OPACITY),
      },
      origin,
    );
  });
  for (const tile of tiles) {
    list.add(
      {
        form: form.text,
        values: [size, 0, 0],
        ...placeOn(corner, {
          x: tile.x,
          y: tile.y,
          width: tile.width,
          height: tile.height,
        }),
        texture: tile.texture,
        page: tile.page,
        opacity,
      },
      origin,
    );
  }
}

export function encodeMark(mark: Mark, list: InstanceList, context: EncodeContext): void {
  const { palette, origin } = context;
  switch (mark.type) {
    case 'frame':
      list.add(
        {
          form: form.frame,
          values: [mark.width, mark.gap, 0],
          ...mark.rect,
          turn: mark.turn,
          fill: palette.packed(mark.between),
          line: palette.packed(mark.color),
        },
        origin,
      );
      return;
    case 'handle':
      list.add(
        {
          form: form.handle,
          values: [mark.size, mark.isRound ? mark.size / 2 : HANDLE_RADIUS, 0],
          ...mark.at,
          turn: mark.turn,
          width: 0,
          height: 0,
          fill: palette.packed(mark.fill),
          line: palette.packed('selection'),
        },
        origin,
      );
      return;
    case 'area':
      list.add(
        {
          form: form.frame,
          values: [1, 0, 1],
          ...mark.rect,
          fill: palette.packed('selection', AREA_OPACITY),
          line: palette.packed('selection'),
        },
        origin,
      );
      return;
    case 'drawing':
      encodeGroup(mark.group, list, context);
  }
}

interface SimpleOutline {
  readonly form: 1 | 2 | 3;
  readonly rect: Rect;
  /** Of the corners of a rectangle. */
  readonly radius: number;
}

/** What the shader can draw in one piece, with smooth edges at every zoom. Null for all else. */
function simpleOutline(path: readonly PathCommand[]): SimpleOutline | null {
  const kinds = path.map(([kind]) => kind).join('');
  const ends = path.flatMap((command) =>
    command[0] === 'Z' ? [] : [{ x: Number(command.at(-2)), y: Number(command.at(-1)) }],
  );
  const [xs, ys] = [ends.map(({ x }) => x), ends.map(({ y }) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const rect = { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  const [first] = ends;
  if (first === undefined) return null;
  if (kinds === 'MCCCCZ') return { form: form.ellipse, rect, radius: 0 };
  if (kinds === 'MLCLCLCLCZ') return { form: form.rectangle, rect, radius: first.x - x };
  if (kinds !== 'MLLLZ') return null;
  const isAt = (share: number, from: number, length: number, value: number): boolean =>
    Math.abs(from + share * length - value) < SAME_PLACE;
  const matches = (corners: readonly Point[]): boolean =>
    corners.every((corner, index) => {
      const end = ends[index] ?? first;
      return isAt(corner.x, x, rect.width, end.x) && isAt(corner.y, y, rect.height, end.y);
    });
  if (matches(RECTANGLE)) return { form: form.rectangle, rect, radius: 0 };
  return matches(DIAMOND) ? { form: form.diamond, rect, radius: 0 } : null;
}

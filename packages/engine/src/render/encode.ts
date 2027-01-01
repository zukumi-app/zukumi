import type { Point, Rect } from '@zukumi/model';
import { patternNumber } from '../dash-patterns.ts';
import { placedAt, transformed } from '../geometry.ts';
import { curlOf } from '../kinds/curl.ts';
import type {
  ColorName,
  DrawGroup,
  DrawItem,
  LaidOutText,
  Matrix,
  RibbonItem,
} from '../kinds/draw-item.ts';
import { form, type InstanceList } from './instances.ts';
import { toneOnPaper } from './marker-look.ts';
import { largestSizeIn } from '../text/index.ts';
import type { Palette } from './palette.ts';
import { type MeshPiece, pathMesh } from './path-mesh.ts';
import { jointOf, NOWHERE, visiblePoints } from './ribbon-points.ts';
import { pictureKey, type PictureItem } from './pictures.ts';
import { type SimpleOutline, simpleOutline } from './simple-outline.ts';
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
      readonly opacity?: number;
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

/** Height and strength of the bars that stand for text too small to read. */
const BAR_HEIGHT = 0.42;
const BAR_OPACITY = 0.4;
/** Where letters stand within their line, as a share of its height. */
const BASELINE = 0.76;
const AREA_OPACITY = 0.12;
const HANDLE_RADIUS = 2;

/** Returns whether curves were cut into pieces, which then only suit this tolerance. */
export function encodeGroup(group: DrawGroup, list: InstanceList, context: EncodeContext): boolean {
  let hasPieces = false;
  for (const item of group.items) {
    if (item.type === 'paper') encodePaper(item, group, list, context);
    else if (item.type === 'text') encodeText(item, group, list, context);
    else if (item.type === 'ribbon') {
      encodeRibbon(item, group, list, context);
      hasPieces = true;
    } else if (item.type === 'image' || item.type === 'emoji' || item.type === 'portrait') {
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

type PathItem = Extract<DrawItem, { type: 'path' }>;

interface PathLook {
  readonly opacity: number;
  readonly fill: number;
  readonly line: number;
}

/** Returns whether the path was cut into pieces along its curves. */
function encodePath(
  item: PathItem,
  group: DrawGroup,
  list: InstanceList,
  { palette, origin, tolerance }: EncodeContext,
): boolean {
  const { path, stroke } = item;
  const look = pathLookOf(item, group, palette);
  const known = simpleOutline(path);
  if (known !== null && !needsPieces(known, stroke)) {
    const style = stroke === null || stroke.style === 'solid' ? 0 : patternNumber[stroke.style];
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
  const target = { matrix: group.matrix, origin, look, list };
  for (const piece of pathMesh(path, { isFilled: item.fill !== null, stroke, tolerance })) {
    encodePiece(piece, target);
  }
  return path.some(([kind]) => kind === 'C' || kind === 'Q');
}

function pathLookOf(
  { fill, stroke, opacity = 1 }: PathItem,
  group: DrawGroup,
  palette: Palette,
): PathLook {
  return {
    opacity: group.opacity * opacity,
    fill: fill === null ? 0 : palette.packed(fill),
    line: stroke === null ? 0 : palette.packed(stroke.color),
  };
}

/**
 * The shader measures dashes along straight sides, so at round corners they would be bent. Around
 * an outline in one piece it only knows the two usual patterns.
 */
function needsPieces({ radius }: SimpleOutline, stroke: PathItem['stroke']): boolean {
  if (stroke === null || stroke.style === 'solid') return false;
  return radius > 0 || (stroke.style !== 'dashed' && stroke.style !== 'dotted');
}

function encodePiece(
  { form: name, numbers, width, pattern, period, phase }: MeshPiece,
  {
    matrix,
    origin,
    look,
    list,
  }: {
    readonly matrix: Matrix;
    readonly origin: Point;
    readonly look: PathLook;
    readonly list: InstanceList;
  },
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
      values: [width, period, pattern],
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

/** Only the place of an image shows as an area before it is there. */
function encodePicture(
  item: PictureItem,
  group: DrawGroup,
  list: InstanceList,
  { palette, origin }: EncodeContext,
): void {
  const [width, height] =
    item.type === 'image' ? [item.width, item.height] : [item.size, item.size];
  const crop = item.type === 'image' ? item.crop : WHOLE;
  const corner = item.type === 'portrait' ? { x: item.x, y: item.y } : NOWHERE;
  list.beginRun({ picture: pictureKey(item) });
  list.add(
    {
      form: form.picture,
      ...placeOn(group, { ...corner, width, height }),
      texture: [crop.x, crop.y, crop.width, crop.height],
      opacity: group.opacity,
      fill: item.type === 'image' ? palette.packed('line') : 0,
    },
    origin,
  );
  list.beginRun('plain');
}

function encodeRibbon(
  item: RibbonItem,
  { matrix, opacity }: DrawGroup,
  list: InstanceList,
  { palette, origin, tolerance }: EncodeContext,
): void {
  const fill = palette.packed(item.color);
  const line = palette.packed(toneOnPaper(item.color));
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
        line,
      },
      NOWHERE,
    );
  });
  list.beginRun('plain');
}

/** Bars and letters are both there. The zoom decides on the graphics card which of them shows. */
function encodeText(
  item: Extract<DrawItem, { type: 'text' }>,
  { matrix, opacity }: DrawGroup,
  list: InstanceList,
  { palette, origin, tilesOf }: EncodeContext,
): void {
  const { text, color, scale, isExtra = false } = item;
  const { fontSize, offsetTop, lines } = text.layout;
  const corner = { matrix: placedAt(matrix, item) };
  const size = largestSizeIn(text.layout) * scale;
  const tiles = [...tilesOf(text)];
  lines.forEach((line) => {
    if (line.width === 0 || isExtra) return;
    const start = line.direction === 'rtl' ? text.boxWidth - line.inset - line.width : line.inset;
    list.add(
      {
        form: form.bar,
        values: [size, tiles.length === 0 ? 0 : 1, 0],
        ...placeOn(corner, {
          x: start * scale,
          y: (offsetTop + line.top + BASELINE * line.height - BAR_HEIGHT * fontSize) * scale,
          width: line.width * scale,
          height: BAR_HEIGHT * fontSize * scale,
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
          fill: palette.packed(mark.fill, mark.opacity),
          line: palette.packed('selection', mark.opacity),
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

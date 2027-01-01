import { tokens } from '@zukumi/design';
import {
  connectorEnds,
  decodeStroke,
  isDarkPaper,
  mindmapTopic,
  objectSize,
  plainText,
  rectBetween,
  type AnyPaper,
  type BoardObject,
  type FreeColor,
  type Id,
  type Point,
  type Rect,
  type ShapeVariant,
} from '@zukumi/model';

export interface PreviewItem {
  readonly id: string;
  readonly kind: BoardObject['kind'];
  readonly variant: ShapeVariant;
  readonly rect: Rect;
  /** Names of colour tokens. A mixed colour stands at the end of its name. */
  readonly fill: string;
  readonly stroke: string;
  /** Colour of the text: paper keeps its dark ink in both schemes, the board does not. */
  readonly ink: 'note-meta' | 'ink-soft' | FreeColor;
  /** Path of what is only a line. */
  readonly line: string | null;
  /** Calm bars in place of lines of text, as text is too small to read here. */
  readonly bars: readonly Rect[];
}

const smallestView = { width: 900, height: 540 };
const margin = 40;
const lineHeight = 1.3;
/** Average width of a letter in relation to its height. */
const letterWidth = 0.52;

type KindOf<Kind extends BoardObject['kind']> = Extract<BoardObject, { readonly kind: Kind }>;

export function previewItems(objects: readonly BoardObject[]): PreviewItem[] {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return objects.map((object) => itemOf(object, byId));
}

function itemOf(object: BoardObject, byId: ReadonlyMap<Id, BoardObject>): PreviewItem {
  if (object.kind === 'note') return noteItem(object);
  if (object.kind === 'shape') return shapeItem(object);
  if (object.kind === 'text') return textItem(object);
  if (object.kind === 'connector') return connectorItem(object, byId);
  if (object.kind === 'stroke') return strokeItem(object);
  // Everything else is an area whose content is too small to recognise.
  const fill = object.kind === 'frame' ? paperToken(object.props.fill) : 'surface';
  const line = object.kind === 'frame' ? object.props.lineColor : 'usual';
  const stroke = line === 'usual' ? 'frame-line' : inkToken(line);
  return { ...base(object, rectOf(object, leastHeight(object))), fill, stroke };
}

/** Of objects as high as their text, which nobody measures for a small picture. */
function leastHeight({ kind, props }: BoardObject): number {
  if (kind !== 'mindmap_node') return tokens.boardObjects.card.height;
  return mindmapTopic[props.density].leastHeight;
}

function noteItem(object: KindOf<'note'>): PreviewItem {
  const rect = rectOf(object, 0);
  const size = 24 * object.props.scale;
  return {
    ...base(object, rect),
    fill: `note-${object.props.color}`,
    ink: inkOn(object.props.color),
    bars: barsFor(textOf(object), inset(rect, size), size, true),
  };
}

function shapeItem(object: KindOf<'shape'>): PreviewItem {
  const rect = rectOf(object, 0);
  const { variant, fill, stroke } = object.props;
  return {
    ...base(object, rect),
    variant,
    fill: paperToken(fill),
    ink: fill === 'none' ? 'ink-soft' : inkOn(fill),
    stroke: stroke === 'none' ? 'none' : inkToken(stroke),
    bars: barsFor(textOf(object), inset(rect, rect.width * 0.16), object.props.fontSize, true),
  };
}

function textItem(object: KindOf<'text'>): PreviewItem {
  const { width, fontSize } = object.props;
  const text = textOf(object);
  const rect = rectOf(object, lineCount(text, width, fontSize) * fontSize * lineHeight);
  return { ...base(object, rect), bars: barsFor(text, rect, fontSize, false) };
}

function connectorItem(
  object: KindOf<'connector'>,
  byId: ReadonlyMap<Id, BoardObject>,
): PreviewItem {
  const { start, end } = connectorEnds(object, (id) => byId.get(id));
  return {
    ...base(object, rectBetween(start, end)),
    stroke: inkToken(object.props.color),
    line: `M${pathPoint(start)}L${pathPoint(end)}`,
  };
}

function strokeItem(object: KindOf<'stroke'>): PreviewItem {
  const { tool, color, points, x, y } = object.props;
  const places = decodeStroke(points).map((point) => pathPoint(point, { x, y }));
  return {
    ...base(object, rectOf(object, 0)),
    stroke: tool === 'marker' ? `marker-${color}` : inkToken(color),
    line: `M${places.join('L')}`,
  };
}

function textOf({ texts }: BoardObject): string {
  return plainText(texts['text']?.content ?? { type: 'doc', content: [] });
}

/** The shown part: all items with a margin, never closer than a usual screen. */
export function previewView(items: readonly PreviewItem[]): Rect {
  const left = Math.min(...items.map(({ rect }) => rect.x)) - margin;
  const top = Math.min(...items.map(({ rect }) => rect.y)) - margin;
  const right = Math.max(...items.map(({ rect }) => rect.x + rect.width)) + margin;
  const bottom = Math.max(...items.map(({ rect }) => rect.y + rect.height)) + margin;
  const width = Math.max(right - left, smallestView.width);
  const height = Math.max(bottom - top, smallestView.height);
  return {
    x: (left + right - width) / 2,
    y: (top + bottom - height) / 2,
    width,
    height,
  };
}

function base(object: BoardObject, rect: Rect): PreviewItem {
  const { id, kind } = object;
  return {
    id,
    kind,
    variant: 'rectangle',
    rect,
    fill: 'none',
    stroke: 'none',
    ink: 'ink-soft',
    line: null,
    bars: [],
  };
}

function pathPoint({ x, y }: Point, corner: Point = { x: 0, y: 0 }): string {
  return `${String(x + corner.x)} ${String(y + corner.y)}`;
}

function rectOf(object: BoardObject, contentHeight: number): Rect {
  const { width, height } = objectSize(object);
  const { x, y } = object.props;
  return { x, y, width, height: height === 'content' ? contentHeight : height };
}

function inset({ x, y, width, height }: Rect, by: number): Rect {
  return { x: x + by, y: y + by, width: width - 2 * by, height: height - 2 * by };
}

/** Bright on dark mixed paper. */
function inkOn(paper: AnyPaper): PreviewItem['ink'] {
  return isDarkPaper(paper) ? tokens.colors.dark.ink : 'note-meta';
}

function paperToken(fill: string): string {
  return fill === 'none' ? 'none' : `note-${fill}`;
}

function inkToken(color: string): string {
  return color === 'ink' ? 'ink' : `line-${color}`;
}

function lineCount(text: string, width: number, fontSize: number): number {
  const perLine = Math.max(1, Math.floor(width / (fontSize * letterWidth)));
  return text
    .split('\n')
    .reduce((sum, paragraph) => sum + Math.max(1, Math.ceil(paragraph.length / perLine)), 0);
}

function barsFor(text: string, box: Rect, fontSize: number, isCentred: boolean): Rect[] {
  if (text.trim() === '' || box.width <= 0) return [];
  const step = fontSize * lineHeight;
  const height = fontSize * 0.4;
  const wanted = lineCount(text, box.width, fontSize);
  const count = Math.max(1, Math.min(wanted, Math.floor(box.height / step)));
  const lastShare = Math.max(
    0.35,
    (text.length * fontSize * letterWidth) / box.width - (wanted - 1),
  );
  const top = isCentred ? box.y + (box.height - count * step) / 2 : box.y;
  return Array.from({ length: count }, (_, index) => {
    const width = box.width * (index === wanted - 1 ? Math.min(1, lastShare) : 0.94);
    return {
      x: isCentred ? box.x + (box.width - width) / 2 : box.x,
      y: top + index * step + (step - height) / 2,
      width,
      height,
    };
  });
}

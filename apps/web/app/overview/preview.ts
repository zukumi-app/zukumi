import {
  connectorEnds,
  decodeStroke,
  objectSize,
  plainText,
  type BoardObject,
  type Point,
  type Rect,
  type ShapeVariant,
} from '@zukumi/model';

export interface PreviewItem {
  readonly id: string;
  readonly kind: BoardObject['kind'];
  readonly variant: ShapeVariant;
  readonly rect: Rect;
  /** Names of colour tokens. */
  readonly fill: string;
  readonly stroke: string;
  /** Colour of the text: paper keeps its dark ink in both schemes, the board does not. */
  readonly ink: 'note-meta' | 'ink-soft';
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

export function previewItems(objects: readonly BoardObject[]): PreviewItem[] {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return objects.map((object) => {
    const text = plainText(object.texts.text?.content ?? { type: 'doc', content: [] });
    switch (object.kind) {
      case 'note': {
        const rect = rectOf(object, 0);
        const size = 24 * object.props.scale;
        return {
          ...base(object, rect),
          fill: `note-${object.props.color}`,
          ink: 'note-meta',
          bars: barsFor(text, inset(rect, 24 * object.props.scale), size, true),
        };
      }
      case 'shape': {
        const rect = rectOf(object, 0);
        const { variant, fill, stroke } = object.props;
        return {
          ...base(object, rect),
          variant,
          fill: fill === 'none' ? 'none' : `note-${fill}`,
          ink: fill === 'none' ? 'ink-soft' : 'note-meta',
          stroke: stroke === 'none' ? 'none' : inkToken(stroke),
          bars: barsFor(text, inset(rect, rect.width * 0.16), 18, true),
        };
      }
      case 'text': {
        const { width, fontSize } = object.props;
        const lines = lineCount(text, width, fontSize);
        const rect = rectOf(object, lines * fontSize * lineHeight);
        return { ...base(object, rect), bars: barsFor(text, rect, fontSize, false) };
      }
      case 'connector': {
        const { start, end } = connectorEnds(object, (id) => byId.get(id));
        return {
          ...base(object, rectBetween(start, end)),
          stroke: inkToken(object.props.color),
          line: `M${pathPoint(start)}L${pathPoint(end)}`,
        };
      }
      case 'stroke': {
        const { tool, color, points } = object.props;
        const { x, y } = object.props;
        const places = decodeStroke(points).map((point) => pathPoint(point, { x, y }));
        return {
          ...base(object, rectOf(object, 0)),
          stroke: tool === 'marker' ? `marker-${color}` : inkToken(color),
          line: `M${places.join('L')}`,
        };
      }
      case 'frame': {
        const { fill } = object.props;
        return {
          ...base(object, rectOf(object, 0)),
          fill: fill === 'none' ? 'none' : `note-${fill}`,
          stroke: 'frame-line',
        };
      }
      // Everything else is an area whose content is too small to recognise.
      default:
        return { ...base(object, rectOf(object, 0)), fill: 'surface', stroke: 'frame-line' };
    }
  });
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

function rectBetween(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

function rectOf(object: BoardObject, contentHeight: number): Rect {
  const { width, height } = objectSize(object);
  const { x, y } = object.props;
  return { x, y, width, height: height === 'content' ? contentHeight : height };
}

function inset({ x, y, width, height }: Rect, by: number): Rect {
  return { x: x + by, y: y + by, width: width - 2 * by, height: height - 2 * by };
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

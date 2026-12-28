import {
  distanceToShape,
  plainText,
  shapePath,
  type ObjectOf,
  type Rect,
  type ShapeProps,
} from '@zukumi/model';
import { contains, grow, union } from '../geometry.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import { fixedSize } from '../text/index.ts';
import type { ColorName } from './draw-item.ts';
import { inkName } from './ink-name.ts';
import type { HitPart, KindView, SizeOf } from './kind-view.ts';
import { heightFor, textAreaOf } from './shape-text.ts';

/** Not a field of the shape, because nobody writes it. */
const ASSIGNEE = 'assignee';
const PADDING = 8;
/** Here only the corners of the text come close to the outline, and every bit of width counts. */
const INSCRIBED_PADDING = 2;
const inscribed: ReadonlySet<ShapeProps['variant']> = new Set([
  'diamond',
  'ellipse',
  'octagon',
  'star',
]);

/** Paper keeps its colour in every scheme, so writing on it does too. */
function textColorOf({ fill, textColor }: ShapeProps): ColorName {
  if (fill === 'none') return inkName(textColor);
  return textColor === 'ink' ? 'note-ink' : `note-text-${textColor}`;
}

const paddingOf = ({ variant }: ShapeProps): number =>
  inscribed.has(variant) ? INSCRIBED_PADDING : PADDING;

/** As high as somebody has made it, or higher if its text needs that. */
function heightOf(props: ShapeProps, sizeOf: SizeOf): number {
  const { height } = sizeOf('text');
  if (height === 0) return props.height;
  const needed = heightFor(props.variant, props.width, height + 2 * paddingOf(props));
  return Math.max(props.height, Math.ceil(needed));
}

/** Around the name of the person in charge, null as long as nobody is named. */
function nameArea(shape: ObjectOf<'shape'>, height: number, sizeOf: SizeOf): Rect | null {
  const isNamed = shape.props.assignee !== null && sizeOf(ASSIGNEE).width > 0;
  return isNamed ? later().assigneeRow(shape, height, sizeOf) : null;
}

export const shapeView: KindView<'shape'> = {
  /** The name comes together with its figure, and with everything about its place. */
  captions({ props: { assignee } }, tools): Readonly<Record<string, string>> {
    const name = assignee !== null && areLaterPartsHere() ? tools.personName(assignee) : null;
    return name === null ? {} : { [ASSIGNEE]: name };
  },

  textBox(shape, field, ...[, { sizeOf }]) {
    const { props } = shape;
    if (field === ASSIGNEE) return later().assigneeBox(shape, heightOf(props, sizeOf), sizeOf);
    const { variant, width, height, align, verticalAlign, fontSize } = props;
    const areaAt = (at: number) => grow(textAreaOf(variant, width, at), -paddingOf(props));
    // Lines break the same however high the shape is.
    const { x, width: textWidth } = areaAt(height);
    const { y, height: textHeight } = areaAt(heightOf(props, sizeOf));
    return {
      x,
      y,
      scale: 1,
      width: Math.max(1, textWidth),
      height: Math.max(1, textHeight),
      align,
      verticalAlign,
      attempts: fixedSize(fontSize),
      color: textColorOf(props),
      growsTo: null,
    };
  },

  measure: ({ props }, sizeOf) => ({ width: props.width, height: heightOf(props, sizeOf) }),

  draw(object, context) {
    const { props } = object;
    const text = context.text('text');
    const name = context.text(ASSIGNEE);
    const { x, y } = shapeView.textBox(object, 'text', context.way, context);
    return [
      {
        type: 'path',
        path: shapePath(props.variant, props.width, context.height),
        fill: props.fill === 'none' ? null : `note-${props.fill}`,
        stroke:
          props.stroke === 'none'
            ? null
            : { color: inkName(props.stroke), width: props.strokeWidth, style: props.strokeStyle },
      },
      ...(text === null
        ? []
        : [{ type: 'text', text, color: textColorOf(props), x, y, scale: 1 } as const]),
      ...(name === null ? [] : later().assigneeItems(object, name, context)),
    ];
  },

  assigneePlace: (shape, ...[, sizeOf]) =>
    later().assigneeRow(shape, heightOf(shape.props, sizeOf), sizeOf),

  hit(shape, point, tolerance, { height, sizeOf }): HitPart | null {
    const { props, texts } = shape;
    const distance = distanceToShape(props.variant, props.width, height, point);
    const reach = tolerance + props.strokeWidth / 2;
    if (Math.abs(distance) <= reach) return { type: 'edge' };
    const name = nameArea(shape, height, sizeOf);
    if (name !== null && contains(name, point)) return { type: 'body' };
    if (distance > 0) return null;
    // What lies within an empty shape stays reachable.
    const isEmpty =
      props.fill === 'none' &&
      (texts['text'] === undefined || plainText(texts['text'].content) === '');
    return isEmpty ? null : { type: 'body' };
  },

  opacity: ({ props }) => props.opacity,

  extent(shape, { width, height, sizeOf }) {
    const own = { x: 0, y: 0, width, height };
    return union([own, nameArea(shape, height, sizeOf) ?? own]) ?? own;
  },
};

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
import { slotBox, slotCaptions, slotsOf, squareOf } from './circle-size.ts';
import { linesAlong, swingOf } from './line-styles.ts';
import type { ColorName, DrawItem } from './draw-item.ts';
import { inkName, inkOn } from './ink-name.ts';
import type { DrawContext, HitPart, KindView, SizeOf } from './kind-view.ts';
import { heightFor, textAreaOf } from './shape-text.ts';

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
  return fill === 'none' ? inkName(textColor) : inkOn(fill, textColor);
}

/** The area and its outline. The first line lies on the edge of the area. */
function outlineItems(props: ShapeProps, height: number): DrawItem[] {
  const path = shapePath(props.variant, props.width, height);
  const fill = props.fill === 'none' ? null : (`note-${props.fill}` as const);
  if (props.stroke === 'none') return [{ type: 'path', path, fill, stroke: null }];
  const { strokeWidth: width, strokeStyle: style } = props;
  return linesAlong(path, { color: inkName(props.stroke), width, style }).map((line, index) => ({
    ...{ type: 'path', fill: index === 0 ? fill : null },
    ...line,
  }));
}

/** Below the shape and in an empty one, the number stands on the board. */
function numberColorOf(shape: ObjectOf<'shape'>, { height, sizeOf }: DrawContext): ColorName {
  const [first] = later().circlesOnShape(shape, height, sizeOf);
  const { fill } = shape.props;
  return fill !== 'none' && first !== undefined && first.y < height ? inkOn(fill) : 'ink';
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

/** Around the circles of those in charge, null as long as nobody is to be named. */
function circleArea(shape: ObjectOf<'shape'>, height: number, sizeOf: SizeOf): Rect | null {
  const isNamed = slotsOf(shape).some(({ field }) => sizeOf(field).height > 0);
  return isNamed ? later().areaOfCircles(shape, height, sizeOf) : null;
}

export const shapeView: KindView<'shape'> = {
  /** They come together with the circles, and with everything about their place. */
  captions: (shape, tools) => (areLaterPartsHere() ? slotCaptions(shape, tools) : {}),

  textBox(shape, field, ...[, { sizeOf }]) {
    const { props } = shape;
    if (field !== 'text') {
      const places = later().circlesOnShape(shape, heightOf(props, sizeOf), sizeOf);
      const circle = slotBox(shape, field, places);
      if (circle !== null) return circle;
    }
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
    const { x, y } = shapeView.textBox(object, 'text', context.way, context);
    return [
      ...outlineItems(props, context.height),
      ...(text === null
        ? []
        : [{ type: 'text', text, color: textColorOf(props), x, y, scale: 1 } as const]),
      ...(slotsOf(object).length === 0 || !areLaterPartsHere()
        ? []
        : later().slotItems(
            object,
            later().circlesOnShape(object, context.height, context.sizeOf),
            context,
            { numberColor: numberColorOf(object, context) },
          )),
    ];
  },

  slotPlaces: (shape, sizeOf) =>
    later()
      .circlesOnShape(shape, heightOf(shape.props, sizeOf), sizeOf)
      .map((place) => squareOf(place)),

  hit(shape, point, tolerance, { height, sizeOf }): HitPart | null {
    const { props, texts } = shape;
    const distance = distanceToShape(props.variant, props.width, height, point);
    const reach = tolerance + props.strokeWidth / 2;
    const inwards = swingOf(props.strokeWidth, props.strokeStyle);
    if (distance <= reach && -distance <= reach + inwards) return { type: 'edge' };
    const circle = circleArea(shape, height, sizeOf);
    if (circle !== null && contains(circle, point)) return { type: 'body' };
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
    return union([own, circleArea(shape, height, sizeOf) ?? own]) ?? own;
  },
};

import {
  captionFieldsOf,
  isInTurnedRect,
  outerRectOf,
  placeOfCaption,
  plainText,
  type CaptionPlace,
  type ConnectorProps,
  type ObjectOf,
  type Point,
  type TurnedRect,
} from '@zukumi/model';
import { captionBox, uncoveredParts } from '../connectors/captions.ts';
import { distanceToRoute } from '../connectors/route.ts';
import { courseOf } from '../connectors/way.ts';
import { boundsOf, centerOf, grow, union, type Size } from '../geometry.ts';
import { fixedSize, lineHeightOf } from '../text/index.ts';
import type { DrawItem, LaidOutText, Outline } from './draw-item.ts';
import { inkName } from './ink-name.ts';
import type { KindView, SizeOf, Way } from './kind-view.ts';
import { ellipsePath } from './paths.ts';

type Tip = ConnectorProps['endTip'];

/** Width of a text at the usual size. Larger letters have more room. */
const CAPTION_WIDTH = 200;
const USUAL_SIZE = 16;
/** Room for this many lines. The text stands in the middle of them. */
const CAPTION_LINES = 10;
/** Marks the point a text beside the line belongs to. */
const ANCHOR_RADIUS = 2;
const IN_THE_MIDDLE: CaptionPlace = { at: 0.5, offset: 0 };
const NO_ROOM: Size = { width: 0, height: 0 };
/** Average width of a letter in relation to its height. */
const LETTER_WIDTH = 0.55;
/** Length of a tip on a line without width, and what every unit of width adds. */
const TIP_LENGTH = 8;
const TIP_GROWTH = 2;
/** Half of its width in relation to its length. */
const TIP_SPREAD = 0.45;
const DOT_RADIUS = 0.35;

export const connectorView: KindView<'connector'> = {
  textBox({ props }, field, way, sizeOf) {
    const { fontSize } = props;
    const width = CAPTION_WIDTH * Math.max(1, fontSize / USUAL_SIZE);
    const height = CAPTION_LINES * lineHeightOf(fontSize);
    const place = placeOfCaption(props, field) ?? IN_THE_MIDDLE;
    const box = captionBox(courseOf(way), place, {
      size: sizeOf(field),
      direction: props.textDirection,
    });
    const turn = (box.rotation * Math.PI) / 180;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const middle = centerOf(box);
    return {
      x: middle.x - (cos * width - sin * height) / 2,
      y: middle.y - (sin * width + cos * height) / 2,
      scale: 1,
      turn,
      width,
      height,
      align: 'center',
      centersLists: true,
      attempts: fixedSize(fontSize),
      color: 'ink',
      growsTo: null,
    };
  },

  draw(object, context) {
    const { way } = context;
    const { startTip, endTip, strokeWidth, strokeStyle, color } = object.props;
    const course = courseOf(way);
    const stroke: Outline = { color: inkName(color), width: strokeWidth, style: strokeStyle };
    const size = Math.min(TIP_LENGTH + TIP_GROWTH * strokeWidth, course.length / 2);
    const between = [
      insetOf(startTip, size, strokeWidth),
      course.length - insetOf(endTip, size, strokeWidth),
    ] as const;
    const captions = captionsOn(object, way, (field) => {
      const text = context.text(field);
      return text !== null && text.layout.width > 0 ? sizeOfText(text) : context.sizeOf(field);
    });
    return [
      ...uncoveredParts(course, captions, between).map(([from, to]): DrawItem => ({
        type: 'path',
        path: course.between(from, to),
        fill: null,
        stroke,
      })),
      ...tipItems(startTip, course.at(0), course.at(size), stroke),
      ...tipItems(endTip, course.at(course.length), course.at(course.length - size), stroke),
      ...captions
        .filter(({ offset }) => offset !== 0)
        .map(({ at }) => anchorItem(course.at(at * course.length), stroke)),
      ...captions.flatMap(({ field }): DrawItem[] => {
        const text = context.text(field);
        if (text === null || text.layout.width === 0) return [];
        const { x, y, turn = 0 } = connectorView.textBox(object, field, way, context.sizeOf);
        return [{ type: 'text', text, color: 'ink', x, y, scale: 1, turn }];
      }),
    ];
  },

  hit(object, point, tolerance, { way, sizeOf }) {
    const own = captionsOn(object, way, (field) => {
      const size = sizeOf(field);
      return size.width > 0 ? size : aboutSizeOf(object, field);
    }).findLast(({ box }) => isInTurnedRect({ ...box, ...grow(box, tolerance) }, point));
    if (own !== undefined) return { type: 'body', field: own.field };
    const reach = tolerance + object.props.strokeWidth / 2;
    return distanceToRoute(way, point) <= reach ? { type: 'body' } : null;
  },

  opacity: () => 1,

  extent(object, { way }) {
    const { strokeWidth } = object.props;
    const line = boundsOf(way) ?? { x: 0, y: 0, width: 0, height: 0 };
    const drawn = grow(line, (TIP_LENGTH + TIP_GROWTH * strokeWidth) * TIP_SPREAD + strokeWidth);
    const captions = captionsOn(object, way, (field) => aboutSizeOf(object, field));
    return union([drawn, ...captions.map(({ box }) => outerRectOf(box))]) ?? drawn;
  },
};

/** A text that can be seen on a connector, and where. */
export interface PlacedCaption extends CaptionPlace {
  readonly field: string;
  readonly box: TurnedRect;
}

/** All texts of a connector along its way. One that is only being begun takes no room yet. */
export function captionsOn(
  { props }: ObjectOf<'connector'>,
  way: Way,
  sizeOf: SizeOf,
): PlacedCaption[] {
  const written = captionFieldsOf(props).flatMap((field) => {
    const place = placeOfCaption(props, field);
    const size = sizeOf(field);
    return place === null || size.width <= 1 ? [] : [{ field, place, size }];
  });
  // Most connectors have nothing written on them, and measuring the way takes its time.
  if (written.length === 0) return [];
  const course = courseOf(way);
  return written
    .map(({ field, place, size }) => {
      const box = captionBox(course, place, { size, direction: props.textDirection });
      return { ...place, field, box };
    })
    .sort((a, b) => a.at - b.at);
}

function sizeOfText({ layout }: LaidOutText): Size {
  return { width: layout.width, height: layout.lines.length * layout.lineHeight };
}

function anchorItem({ x, y }: Point, { color, width }: Outline): DrawItem {
  const radius = ANCHOR_RADIUS + width / 2;
  const area = { x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius };
  return { type: 'path', path: ellipsePath(area), fill: color, stroke: null };
}

/** How far before the end the line stops, so that it does not show beside or beyond the tip. */
function insetOf(tip: Tip, size: number, strokeWidth: number): number {
  switch (tip) {
    case 'none':
      return 0;
    case 'arrow':
      return strokeWidth / 2;
    case 'triangle':
      // A little further than the back of the triangle, which leaves no seam.
      return size * 0.9;
    case 'dot':
      return size * DOT_RADIUS;
  }
}

/** The tip touches `end` and comes from the direction of `back`. */
function tipItems(tip: Tip, end: Point, back: Point, { color, width }: Outline): DrawItem[] {
  const size = Math.hypot(end.x - back.x, end.y - back.y);
  if (tip === 'none' || size === 0) return [];
  const along = { x: (end.x - back.x) / size, y: (end.y - back.y) / size };
  const place = (before: number, beside: number): [number, number] => [
    end.x - along.x * before - along.y * beside,
    end.y - along.y * before + along.x * beside,
  ];
  if (tip === 'dot') {
    const radius = size * DOT_RADIUS;
    const [x, y] = place(radius, 0);
    const rect = { x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius };
    return [{ type: 'path', path: ellipsePath(rect), fill: color, stroke: null }];
  }
  const spread = size * TIP_SPREAD;
  if (tip === 'triangle') {
    const path = [
      ['M', ...place(size, spread)],
      ['L', ...place(0, 0)],
      ['L', ...place(size, -spread)],
      ['Z'],
    ] as const;
    return [{ type: 'path', path, fill: color, stroke: null }];
  }
  const path = [
    ['M', ...place(size, spread)],
    ['L', ...place(width / 2, 0)],
    ['L', ...place(size, -spread)],
  ] as const;
  return [{ type: 'path', path, fill: null, stroke: { color, width, style: 'solid' } }];
}

/** About how much room a text takes. Its exact size only matters for drawing. */
function aboutSizeOf({ props, texts }: ObjectOf<'connector'>, field: string): Size {
  const content = texts[field]?.content;
  if (content === undefined) return NO_ROOM;
  const { fontSize } = props;
  const most = CAPTION_WIDTH * Math.max(1, fontSize / USUAL_SIZE);
  const widths = plainText(content)
    .split('\n')
    .map((text) => text.length * fontSize * LETTER_WIDTH);
  const lines = widths.reduce((sum, own) => sum + Math.max(1, Math.ceil(own / most)), 0);
  return { width: Math.min(most, Math.max(0, ...widths)), height: lines * lineHeightOf(fontSize) };
}

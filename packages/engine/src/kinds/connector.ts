import {
  captionFieldsOf,
  captionLookOf,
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
import { highestBow } from '../connectors/bow-reach.ts';
import { distanceToRoute } from '../connectors/route.ts';
import { tipLengthOf } from '../connectors/tips.ts';
import { courseOf, type Course } from '../connectors/way.ts';
import { boundsOf, centerOf, grow, union, type Size } from '../geometry.ts';
import { later } from '../later/index.ts';
import { fixedSize, lineHeightOf, linesHeight } from '../text/index.ts';
import { doubleDistance, drawnWidth, linesAlong } from './line-styles.ts';
import type { DrawItem, LaidOutText, Outline } from './draw-item.ts';
import { inkName } from './ink-name.ts';
import type { KindView, SizeOf, Way } from './kind-view.ts';
import { ellipsePath } from './paths.ts';

type Tip = ConnectorProps['endTip'];
type LineLook = Pick<Outline, 'color' | 'width'>;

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
/** Half of its width in relation to its length. */
const TIP_SPREAD = 0.45;
const DOT_RADIUS = 0.35;

export const connectorView: KindView<'connector'> = {
  textBox({ props }, field, way, { sizeOf }) {
    const { fontSize, textDirection: direction } = captionLookOf(props, field);
    const width = CAPTION_WIDTH * Math.max(1, fontSize / USUAL_SIZE);
    const height = CAPTION_LINES * lineHeightOf(fontSize);
    const place = placeOfCaption(props, field) ?? IN_THE_MIDDLE;
    const box = captionBox(courseOf(way), place, { size: sizeOf(field), direction });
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
    const { startTip, endTip, strokeWidth, strokeStyle } = object.props;
    const course = courseOf(way);
    const look = { color: inkName(object.props.color), width: strokeWidth };
    const [startSize, endSize] = tipSizesOf(object, course);
    const between = [
      insetOf(startTip, startSize, object.props),
      course.length - insetOf(endTip, endSize, object.props),
    ] as const;
    const captions = captionsOn(object, way, (field) => {
      const text = context.text(field);
      return text !== null && text.layout.width > 0 ? sizeOfText(text) : context.sizeOf(field);
    });
    const [first, last] = betweenTips(object, course);
    const crossings = (context.crossings ?? []).filter(
      ({ at, reach }) => at - reach >= first && at + reach <= last,
    );
    return [
      ...uncoveredParts(course, captions, between).flatMap((part): DrawItem[] => {
        const path =
          crossings.length === 0
            ? course.between(...part)
            : later().bowedPart(course, part, crossings);
        return linesAlong(path, { ...look, style: strokeStyle }).map((line) => ({
          ...{ type: 'path', fill: null },
          ...line,
        }));
      }),
      ...tipItems(startTip, course.at(0), course.at(startSize), look),
      ...tipItems(endTip, course.at(course.length), course.at(course.length - endSize), look),
      ...captions
        .filter(({ offset }) => offset !== 0)
        .map(({ at }) => anchorItem(course.at(at * course.length), look)),
      ...captions.flatMap(({ field }): DrawItem[] => {
        const text = context.text(field);
        if (text === null || text.layout.width === 0) return [];
        const { x, y, turn = 0 } = connectorView.textBox(object, field, way, context);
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
    const { strokeWidth, strokeStyle } = object.props;
    const reach = tolerance + drawnWidth(strokeWidth, strokeStyle) / 2;
    return distanceToRoute(way, point) <= reach ? { type: 'body' } : null;
  },

  opacity: () => 1,

  extent(object, { way }) {
    const { strokeWidth, strokeStyle } = object.props;
    const wide = drawnWidth(strokeWidth, strokeStyle);
    const line = boundsOf(way) ?? { x: 0, y: 0, width: 0, height: 0 };
    const beside = Math.max(tipLengthOf(strokeWidth) * TIP_SPREAD + strokeWidth, wide);
    const drawn = grow(line, canJump(object) ? Math.max(beside, highestBow(wide)) : beside);
    const captions = captionsOn(object, way, (field) => aboutSizeOf(object, field));
    return union([drawn, ...captions.map(({ box }) => outerRectOf(box))]) ?? drawn;
  },
};

/** Whether it may make bows over others. A curved one neither makes nor gets any. */
export function canJump({ props: { route, jumpsLines } }: ObjectOf<'connector'>): boolean {
  return jumpsLines && route !== 'curved';
}

/** At the start and at the end. With little room before a corner a tip gets smaller, up to a half. */
function tipSizesOf(
  { props: { strokeWidth, route } }: ObjectOf<'connector'>,
  { straights, length }: Course,
): readonly [number, number] {
  const most = Math.min(tipLengthOf(strokeWidth), length / 2);
  const sizeOn = (piece = Infinity): number => Math.min(most, Math.max(piece, most / 2));
  if (route !== 'elbow') return [most, most];
  return [sizeOn(straights[0]?.length), sizeOn(straights.at(-1)?.length)];
}

/** Distances between which there are no tips. */
export function betweenTips(
  object: ObjectOf<'connector'>,
  course: Course,
): readonly [number, number] {
  const { startTip, endTip } = object.props;
  const [start, end] = tipSizesOf(object, course);
  return [startTip === 'none' ? 0 : start, course.length - (endTip === 'none' ? 0 : end)];
}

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
      const { textDirection: direction } = captionLookOf(props, field);
      const box = captionBox(course, place, { size, direction });
      return { ...place, field, box };
    })
    .sort((a, b) => a.at - b.at);
}

function sizeOfText({ layout }: LaidOutText): Size {
  return { width: layout.width, height: linesHeight(layout) };
}

function anchorItem({ x, y }: Point, { color, width }: LineLook): DrawItem {
  const radius = ANCHOR_RADIUS + width / 2;
  const area = { x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius };
  return { type: 'path', path: ellipsePath(area), fill: color, stroke: null };
}

/** How far before the end the line stops, so that it does not show beside or beyond the tip. */
function insetOf(
  tip: Tip,
  size: number,
  { strokeWidth, strokeStyle }: Pick<ConnectorProps, 'strokeWidth' | 'strokeStyle'>,
): number {
  switch (tip) {
    case 'none':
      return 0;
    case 'arrow': {
      // Both lines of a double one end at the sides of the tip.
      const beside = strokeStyle === 'double' ? doubleDistance(strokeWidth) / 2 : 0;
      return Math.min(size, strokeWidth / 2 + beside / TIP_SPREAD);
    }
    case 'triangle':
      // A little further than the back of the triangle, which leaves no seam.
      return size * 0.9;
    case 'dot':
      return size * DOT_RADIUS;
  }
}

/** The tip touches `end` and comes from the direction of `back`. */
function tipItems(tip: Tip, end: Point, back: Point, { color, width }: LineLook): DrawItem[] {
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
export function aboutSizeOf({ props, texts }: ObjectOf<'connector'>, field: string): Size {
  const content = texts[field]?.content;
  if (content === undefined) return NO_ROOM;
  const { fontSize } = captionLookOf(props, field);
  const most = CAPTION_WIDTH * Math.max(1, fontSize / USUAL_SIZE);
  const widths = plainText(content)
    .split('\n')
    .map((text) => text.length * fontSize * LETTER_WIDTH);
  const lines = widths.reduce((sum, own) => sum + Math.max(1, Math.ceil(own / most)), 0);
  return { width: Math.min(most, Math.max(0, ...widths)), height: lines * lineHeightOf(fontSize) };
}

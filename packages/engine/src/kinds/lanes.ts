import { kinds, lanePlaces, laneTitleRoom, type ObjectOf, type Rect } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import type { ColorName, DrawItem, PathCommand } from './draw-item.ts';
import type { DrawContext, KindView, TextPlace } from './kind-view.ts';
import { firstLines } from './one-line.ts';
import { rectanglePath, roundedPath } from './paths.ts';
import { titleArea, titleItems, titlePlace, withTitleAbove } from './title-above.ts';

type Lanes = ObjectOf<'lanes'>;

const RADIUS = 6;
const LINE_WIDTH = 1;
const PADDING = 8;
/** In front of the title, for the grip that moves the lane. */
const GRIP_ROOM = 24;
const FONT_SIZE = 16;
const MORE_WIDTH = FONT_SIZE;

export function laneTitleField(lane: string): string {
  return `title/${lane}`;
}

/** The part of each lane where its title stands, from the corner of the object. */
export function laneTitles({ props }: Lanes): (Rect & { readonly id: string })[] {
  const room = laneTitleRoom[props.direction];
  return lanePlaces(props).map(({ id, start, size }) =>
    props.direction === 'rows'
      ? { id, x: 0, y: start, width: room, height: size }
      : { id, x: start, y: 0, width: size, height: room },
  );
}

function sizeOf({ props }: Lanes): { width: number; height: number } {
  const { width, height } = kinds.lanes.size(props);
  return { width, height: Number(height) };
}

function placeOfLaneTitle(lanes: Lanes, field: string): TextPlace {
  const area = laneTitles(lanes).find(({ id }) => laneTitleField(id) === field);
  const { x, y, width, height } = area ?? { x: 0, y: 0, width: 1, height: 1 };
  return {
    x: x + GRIP_ROOM,
    y: y + PADDING,
    scale: 1,
    width: Math.max(1, width - GRIP_ROOM - PADDING - MORE_WIDTH),
    height: Math.max(1, height - 2 * PADDING),
    align: 'start',
    verticalAlign: 'middle',
    attempts: fixedSize(FONT_SIZE),
    color: 'ink',
    growsTo: null,
  };
}

export const lanesView: KindView<'lanes'> = {
  textBox(lanes, field, _way, _sizeOf, titleScale) {
    return field === 'text'
      ? titlePlace(sizeOf(lanes).width, titleScale)
      : placeOfLaneTitle(lanes, field);
  },

  draw(lanes, context) {
    const { width, height } = sizeOf(lanes);
    const outline = roundedPath({ x: 0, y: 0, width, height }, RADIUS);
    const room = laneTitleRoom[lanes.props.direction];
    const [right, down] = lanes.props.direction === 'rows' ? [room, 0] : [0, room];
    const content = { x: right, y: down, width: width - right, height: height - down };
    return [
      filled(outline, 'sunken'),
      filled(roundedPath(content, RADIUS), 'raised'),
      // Only the corners at the ends of the lanes are round.
      filled(
        rectanglePath({
          ...content,
          width: content.width - (right > 0 ? RADIUS : 0),
          height: content.height - (down > 0 ? RADIUS : 0),
        }),
        'raised',
      ),
      ...linesOf(lanes).map(({ x, y, width: across, height: along }) =>
        outlined([
          ['M', x, y],
          ['L', x + across, y + along],
        ]),
      ),
      outlined(outline),
      ...laneTitles(lanes).flatMap(({ id }) => laneTitleItems(lanes, laneTitleField(id), context)),
      ...titleItems(context.text('text'), titlePlace(width, context.titleScale)),
    ];
  },

  /** What lies in a lane stays reachable, so only titles and lines are caught. */
  hit(lanes, point, tolerance, { titleScale }) {
    const { width, height } = sizeOf(lanes);
    const title = laneTitles(lanes).find((area) => contains(area, point));
    if (title !== undefined) return { type: 'body', field: laneTitleField(title.id) };
    const reach = tolerance + LINE_WIDTH / 2;
    const whole = { x: 0, y: 0, width, height };
    if (contains(grow(whole, reach), point)) {
      const isWithin = contains(grow(whole, -reach), point);
      const isAtLine = linesOf(lanes).some((line) => contains(grow(line, reach), point));
      return isWithin && !isAtLine ? null : { type: 'edge' };
    }
    const isAtTitle = contains(titleArea(lanes.texts.text, width, titleScale), point);
    return isAtTitle ? { type: 'body', field: 'text' } : null;
  },

  opacity: () => 1,

  extent: (lanes, { titleScale }) => withTitleAbove(sizeOf(lanes), titleScale),
};

/** Between the lanes, and between the titles and what lies in the lanes. */
function linesOf(lanes: Lanes): Rect[] {
  const { width, height } = sizeOf(lanes);
  const [, ...others] = laneTitles(lanes);
  const room = laneTitleRoom[lanes.props.direction];
  return lanes.props.direction === 'rows'
    ? [
        { x: room, y: 0, width: 0, height },
        ...others.map(({ y }) => ({ x: 0, y, width, height: 0 })),
      ]
    : [
        { x: 0, y: room, width, height: 0 },
        ...others.map(({ x }) => ({ x, y: 0, width: 0, height })),
      ];
}

/** As many lines as the lane has room for, or all of them on a sheet of their own. */
function laneTitleItems(lanes: Lanes, field: string, context: DrawContext): DrawItem[] {
  const text = context.text(field);
  if (text === null || text.layout.width === 0) return [];
  const { x, y, width, height, color } = placeOfLaneTitle(lanes, field);
  const { lines, lineHeight, overflows } = text.layout;
  const isWhole = context.expanded && overflows;
  const fitting = Math.max(1, Math.floor((height ?? 0) / lineHeight));
  const items = firstLines(text, isWhole ? lines.length : fitting, MORE_WIDTH).map(
    ({ text: part, start, down }): DrawItem => ({
      type: 'text',
      text: part,
      color,
      x: x + start,
      y: y + down,
      scale: 1,
    }),
  );
  if (!isWhole) return items;
  const sheet = grow({ x, y, width, height: lines.length * lineHeight }, PADDING / 2);
  return [filled(rectanglePath(sheet), 'sunken'), ...items];
}

function filled(path: readonly PathCommand[], fill: ColorName): DrawItem {
  return { type: 'path', path, fill, stroke: null };
}

function outlined(path: readonly PathCommand[]): DrawItem {
  const stroke = { color: 'frame-line', width: LINE_WIDTH, style: 'solid' } as const;
  return { type: 'path', path, fill: null, stroke };
}

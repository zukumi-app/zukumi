import {
  kinds,
  lanePlaces,
  laneTitleRoom,
  type Density,
  type ObjectOf,
  type Rect,
} from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize, linesHeight, linesWithin } from '../text/index.ts';
import type { ColorName, DrawItem, PathCommand } from './draw-item.ts';
import type { DrawContext, KindView, TextPlace } from './kind-view.ts';
import { firstLines } from './one-line.ts';
import { rectanglePath, roundedPath } from './paths.ts';
import { titleArea, type Titled, titleItems, titlePlace, withTitleAbove } from './title-above.ts';

type Lanes = ObjectOf<'lanes'>;

const LINE_WIDTH = 1;

interface Measures {
  readonly radius: number;
  readonly padding: number;
  /** In front of the title, for the grip that moves the lane. */
  readonly gripRoom: number;
  readonly fontSize: number;
}
const MEASURES: Readonly<Record<Density, Measures>> = {
  compact: { radius: 6, padding: 8, gripRoom: 24, fontSize: 16 },
  regular: { radius: 12, padding: 16, gripRoom: 32, fontSize: 26 },
};

export function laneTitleField(lane: string): string {
  return `title/${lane}`;
}

/** The part of each lane where its title stands, from the corner of the object. */
export function laneTitles({ props }: Lanes): (Rect & { readonly id: string })[] {
  const room = laneTitleRoom[props.density][props.direction];
  return lanePlaces(props).map(({ id, start, size }) =>
    props.direction === 'rows'
      ? { id, x: 0, y: start, width: room, height: size }
      : { id, x: start, y: 0, width: size, height: room },
  );
}

function sizeOf({ props }: Lanes): Titled {
  const { width, height } = kinds.lanes.size(props);
  return { width, height: Number(height), density: props.density };
}

function placeOfLaneTitle(lanes: Lanes, field: string): TextPlace {
  const area = laneTitles(lanes).find(({ id }) => laneTitleField(id) === field);
  const { x, y, width, height } = area ?? { x: 0, y: 0, width: 1, height: 1 };
  const { padding, gripRoom, fontSize } = MEASURES[lanes.props.density];
  return {
    x: x + gripRoom,
    y: y + padding,
    scale: 1,
    width: Math.max(1, width - gripRoom - padding - fontSize),
    height: Math.max(1, height - 2 * padding),
    align: 'start',
    verticalAlign: 'middle',
    attempts: fixedSize(fontSize),
    color: 'ink',
    growsTo: null,
  };
}

export const lanesView: KindView<'lanes'> = {
  textBox(lanes, field, ...[, { titleScale }]) {
    return field === 'text'
      ? titlePlace(sizeOf(lanes), titleScale)
      : placeOfLaneTitle(lanes, field);
  },

  draw(lanes, context) {
    const size = sizeOf(lanes);
    const { width, height } = size;
    const { direction, density } = lanes.props;
    const { radius } = MEASURES[density];
    const outline = roundedPath({ x: 0, y: 0, width, height }, radius);
    const room = laneTitleRoom[density][direction];
    const [right, down] = direction === 'rows' ? [room, 0] : [0, room];
    const content = { x: right, y: down, width: width - right, height: height - down };
    return [
      filled(outline, 'sunken'),
      filled(roundedPath(content, radius), 'raised'),
      // Only the corners at the ends of the lanes are round.
      filled(
        rectanglePath({
          ...content,
          width: content.width - (right > 0 ? radius : 0),
          height: content.height - (down > 0 ? radius : 0),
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
      ...titleItems(context.text('text'), titlePlace(size, context.titleScale)),
    ];
  },

  /** What lies in a lane stays reachable, so only titles and lines are caught. */
  hit(lanes, point, tolerance, { titleScale }) {
    const size = sizeOf(lanes);
    const { width, height } = size;
    const title = laneTitles(lanes).find((area) => contains(area, point));
    if (title !== undefined) return { type: 'body', field: laneTitleField(title.id) };
    const reach = tolerance + LINE_WIDTH / 2;
    const whole = { x: 0, y: 0, width, height };
    if (contains(grow(whole, reach), point)) {
      const isWithin = contains(grow(whole, -reach), point);
      const isAtLine = linesOf(lanes).some((line) => contains(grow(line, reach), point));
      return isWithin && !isAtLine ? null : { type: 'edge' };
    }
    const isAtTitle = contains(titleArea(lanes.texts['text'], size, titleScale), point);
    return isAtTitle ? { type: 'body', field: 'text' } : null;
  },

  opacity: () => 1,

  extent: (lanes, { titleScale }) => withTitleAbove(sizeOf(lanes), titleScale),
};

/** Between the lanes, and between the titles and what lies in the lanes. */
function linesOf(lanes: Lanes): Rect[] {
  const { width, height } = sizeOf(lanes);
  const [, ...others] = laneTitles(lanes);
  const room = laneTitleRoom[lanes.props.density][lanes.props.direction];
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
  const { padding, fontSize } = MEASURES[lanes.props.density];
  const { lines, overflows } = text.layout;
  const isWhole = context.expanded && overflows;
  const fitting = Math.max(1, linesWithin(text.layout, height ?? 0).length);
  const items = firstLines(text, isWhole ? lines.length : fitting, fontSize).map(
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
  const sheet = grow({ x, y, width, height: linesHeight(text.layout) }, padding / 2);
  return [filled(rectanglePath(sheet), 'sunken'), ...items];
}

function filled(path: readonly PathCommand[], fill: ColorName): DrawItem {
  return { type: 'path', path, fill, stroke: null };
}

function outlined(path: readonly PathCommand[]): DrawItem {
  const stroke = { color: 'frame-line', width: LINE_WIDTH, style: 'solid' } as const;
  return { type: 'path', path, fill: null, stroke };
}

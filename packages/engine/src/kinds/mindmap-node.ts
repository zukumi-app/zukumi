import { mindmapTopic, type ObjectOf, type Point, type Rect } from '@zukumi/model';
import { boundsOf, contains, grow, union } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import { inkName } from './ink-name.ts';
import type { KindView, SizeOf, Way } from './kind-view.ts';
import { roundedPath } from './paths.ts';

const { padding: PADDING, leastHeight: LEAST_HEIGHT } = mindmapTopic;
const RADIUS = 12;
const FONT_SIZE = 16;
/** Width up to which a topic grows before its text breaks. */
const LARGEST_TEXT = 280;
const LINE = { branch: 2, root: 3 } as const;
const COUNT = { fontSize: 13, room: 6, height: 20 };

function sizeOfTopic({ props }: ObjectOf<'mindmap_node'>, sizeOf: SizeOf) {
  const text = sizeOf('text');
  // Until the text is laid out, the width measured last has to do.
  const width = text.height === 0 ? props.width : Math.max(mindmapTopic.leastText, text.width);
  return {
    width: Math.ceil(width) + 2 * PADDING.x,
    height: Math.max(LEAST_HEIGHT, text.height + 2 * PADDING.y),
  };
}

/** From the side of a topic to that of its branch, in the coordinates of the topic. */
export function wayToBranch(topic: Rect, branch: Rect): Way {
  const isRight = topic.x >= branch.x + branch.width;
  const start: Point = { x: isRight ? 0 : topic.width, y: topic.height / 2 };
  const end: Point = {
    x: branch.x + (isRight ? branch.width : 0) - topic.x,
    y: branch.y + branch.height / 2 - topic.y,
  };
  const middle = (start.x + end.x) / 2;
  return [
    ['M', start.x, start.y],
    ['C', middle, start.y, middle, end.y, end.x, end.y],
  ];
}

/** Where the number of hidden topics stands: on the side on which they would grow. */
function countPlace({ width, height }: { width: number; height: number }, way: Way, text: number) {
  const [first] = way;
  const growsLeft = first?.[0] === 'M' && first[1] > 0;
  const own = text + 2 * COUNT.room;
  const x = growsLeft ? -own - COUNT.room : width + COUNT.room;
  return { x, y: (height - COUNT.height) / 2, width: own, height: COUNT.height };
}

export const mindmapNodeView: KindView<'mindmap_node'> = {
  captions(_, { count }): Readonly<Record<string, string>> {
    return count === 0 ? {} : { count: String(count) };
  },

  textBox(topic, field, way, sizeOf) {
    const usual = { scale: 1, height: null, align: 'start', color: 'ink', growsTo: null } as const;
    if (field === 'count') {
      const place = countPlace(sizeOfTopic(topic, sizeOf), way, sizeOf('count').width);
      return {
        ...usual,
        x: place.x + COUNT.room,
        y: place.y + 1,
        width: 60,
        attempts: fixedSize(COUNT.fontSize),
      };
    }
    const { height } = sizeOfTopic(topic, sizeOf);
    return {
      ...usual,
      x: PADDING.x,
      y: Math.max(PADDING.y, (height - sizeOf('text').height) / 2),
      width: Math.min(LARGEST_TEXT, Math.max(mindmapTopic.leastText, topic.props.width)),
      attempts: fixedSize(FONT_SIZE),
      growsTo: LARGEST_TEXT,
    };
  },

  measure: sizeOfTopic,

  draw(topic, context) {
    const { props } = topic;
    const size = sizeOfTopic(topic, context.sizeOf);
    const color = inkName(props.color);
    const width = props.branch === null ? LINE.root : LINE.branch;
    const count = context.text('count');
    const badge = countPlace(size, context.way, count?.layout.width ?? 0);
    return [
      ...(context.way.length === 0
        ? []
        : [
            {
              type: 'path',
              path: context.way,
              fill: null,
              stroke: { color, width: LINE.branch, style: 'solid' },
            } as const,
          ]),
      {
        type: 'path',
        path: roundedPath({ x: 0, y: 0, ...size }, RADIUS),
        fill: 'raised',
        stroke: { color, width, style: 'solid' },
      },
      ...(count === null
        ? []
        : [
            {
              type: 'path',
              path: roundedPath(badge, COUNT.height / 2),
              fill: 'raised',
              stroke: { color, width: 1, style: 'solid' },
            } as const,
          ]),
      ...['text', 'count'].flatMap((field): DrawItem[] => {
        const text = context.text(field);
        if (text === null || text.layout.width === 0) return [];
        const place = mindmapNodeView.textBox(topic, field, context.way, context.sizeOf);
        return [{ type: 'text', text, color: place.color, x: place.x, y: place.y, scale: 1 }];
      }),
    ];
  },

  hit(topic, point, tolerance, { sizeOf }) {
    const rect = { x: 0, y: 0, ...sizeOfTopic(topic, sizeOf) };
    return contains(grow(rect, tolerance), point) ? { type: 'body' } : null;
  },

  /** With the line to its branch and the number of what it hides. */
  extent(topic, { way, sizeOf }) {
    const size = sizeOfTopic(topic, sizeOf);
    const badge = countPlace(size, way, sizeOf('count').width);
    const line = boundsOf(way);
    const parts = [{ x: 0, y: 0, ...size }, ...(line === null ? [] : [line])];
    return (
      union(sizeOf('count').width === 0 ? parts : [...parts, badge]) ?? { x: 0, y: 0, ...size }
    );
  },

  opacity: () => 1,
};

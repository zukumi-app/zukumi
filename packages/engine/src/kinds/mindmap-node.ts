import { mindmapTopic, type Density, type ObjectOf, type Point, type Rect } from '@zukumi/model';
import { boundsOf, contains, grow, type Size, union } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import { inkName } from './ink-name.ts';
import type { KindView, SizeOf, Way } from './kind-view.ts';
import { roundedPath } from './paths.ts';

const RADIUS = 12;
const LINE = { branch: 2, root: 3 } as const;

interface Measures {
  readonly fontSize: number;
  /** Width up to which a topic grows before its text breaks. */
  readonly largestText: number;
  /** The number of hidden topics. */
  readonly count: { readonly fontSize: number; readonly room: number; readonly height: number };
}
const MEASURES: Readonly<Record<Density, Measures>> = {
  compact: { fontSize: 16, largestText: 280, count: { fontSize: 13, room: 6, height: 20 } },
  regular: { fontSize: 26, largestText: 440, count: { fontSize: 20, room: 8, height: 28 } },
};

function sizeOfTopic({ props }: ObjectOf<'mindmap_node'>, sizeOf: SizeOf): Size {
  const text = sizeOf('text');
  const { padding, leastText, leastHeight } = mindmapTopic[props.density];
  // Until the text is laid out, the width measured last has to do.
  const width = text.height === 0 ? props.width : Math.max(leastText, text.width);
  return {
    width: Math.ceil(width) + 2 * padding.x,
    height: Math.max(leastHeight, text.height + 2 * padding.y),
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
function countPlace({ width, height }: Size, way: Way, text: number, { count }: Measures): Rect {
  const [first] = way;
  const growsLeft = first?.[0] === 'M' && first[1] > 0;
  const own = text + 2 * count.room;
  const x = growsLeft ? -own - count.room : width + count.room;
  return { x, y: (height - count.height) / 2, width: own, height: count.height };
}

export const mindmapNodeView: KindView<'mindmap_node'> = {
  captions(...[, { count }]): Readonly<Record<string, string>> {
    return count === 0 ? {} : { count: String(count) };
  },

  textBox(topic, field, way, { sizeOf }) {
    const usual = { scale: 1, height: null, align: 'start', color: 'ink', growsTo: null } as const;
    const measures = MEASURES[topic.props.density];
    const { padding, leastText } = mindmapTopic[topic.props.density];
    if (field === 'count') {
      const place = countPlace(sizeOfTopic(topic, sizeOf), way, sizeOf('count').width, measures);
      return {
        ...usual,
        x: place.x + measures.count.room,
        y: place.y + 1,
        width: 60,
        attempts: fixedSize(measures.count.fontSize),
      };
    }
    const { height } = sizeOfTopic(topic, sizeOf);
    return {
      ...usual,
      x: padding.x,
      y: Math.max(padding.y, (height - sizeOf('text').height) / 2),
      width: Math.min(measures.largestText, Math.max(leastText, topic.props.width)),
      attempts: fixedSize(measures.fontSize),
      growsTo: measures.largestText,
    };
  },

  measure: sizeOfTopic,

  draw(topic, context) {
    const { props } = topic;
    const size = sizeOfTopic(topic, context.sizeOf);
    const color = inkName(props.color);
    const width = props.branch === null ? LINE.root : LINE.branch;
    const count = context.text('count');
    const measures = MEASURES[props.density];
    const badge = countPlace(size, context.way, count?.layout.width ?? 0, measures);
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
              path: roundedPath(badge, measures.count.height / 2),
              fill: 'raised',
              stroke: { color, width: 1, style: 'solid' },
            } as const,
          ]),
      ...['text', 'count'].flatMap((field): DrawItem[] => {
        const text = context.text(field);
        if (text === null || text.layout.width === 0) return [];
        const place = mindmapNodeView.textBox(topic, field, context.way, context);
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
    const badge = countPlace(size, way, sizeOf('count').width, MEASURES[topic.props.density]);
    const line = boundsOf(way);
    const parts = [{ x: 0, y: 0, ...size }, ...(line === null ? [] : [line])];
    return (
      union(sizeOf('count').width === 0 ? parts : [...parts, badge]) ?? { x: 0, y: 0, ...size }
    );
  },

  opacity: () => 1,
};

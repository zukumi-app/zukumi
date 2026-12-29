import type { Density, Id, Point, Rect } from '@zukumi/model';
import type { Size } from '../geometry.ts';

/** A topic of a mind map. Only the one in the middle has a place of its own. */
export interface Topic extends Size {
  readonly id: Id;
  /** The topic it belongs to. */
  readonly branch: Id | null;
  /** Order among topics of the same branch, from top to bottom. */
  readonly rank: string;
  /** Counts only right next to the root. Everything further out follows its branch. */
  readonly side: 'left' | 'right';
  readonly collapsed: boolean;
  readonly density: Density;
}

export interface Tree {
  readonly rects: ReadonlyMap<Id, Rect>;
  /** How many topics each collapsed one hides. */
  readonly hidden: ReadonlyMap<Id, number>;
}

type Side = Topic['side'];

const GAPS = {
  compact: { across: 48, between: 12 },
  regular: { across: 80, between: 24 },
} as const;

/**
 * Places all topics on both sides of the root. Every topic stands level with the middle of what
 * belongs to it, so nothing overlaps however large the branches grow. The root decides on the gaps.
 */
export function arrangeTree(root: Topic, place: Point, topics: Iterable<Topic>): Tree {
  const { across, between } = GAPS[root.density];
  const byBranch = Map.groupBy(topics, ({ branch }) => branch);
  const childrenOf = ({ id }: Topic): Topic[] => (byBranch.get(id) ?? []).toSorted(compareTopics);
  const rects = new Map<Id, Rect>();
  const hidden = new Map<Id, number>();
  const heights = new Map<Id, number>();

  function measure(topic: Topic): number {
    const children = topic.collapsed ? [] : childrenOf(topic);
    const below = stackedHeight(children.map(measure), between);
    const height = Math.max(topic.height, below);
    heights.set(topic.id, height);
    return height;
  }

  function countBelow(topic: Topic): number {
    return childrenOf(topic).reduce((sum, child) => sum + 1 + countBelow(child), 0);
  }

  /** Returns the topics that belong next to it, none if they are hidden. */
  function put(topic: Topic, x: number, middle: number): Topic[] {
    const { id, width, height } = topic;
    rects.set(id, { x, y: middle - height / 2, width, height });
    const children = childrenOf(topic);
    if (!topic.collapsed) return children;
    if (children.length > 0) hidden.set(id, countBelow(topic));
    return [];
  }

  /** Stacks topics beside another one, together with everything further out. */
  function stack(children: readonly Topic[], edge: number, middle: number, side: Side): void {
    const rooms = children.map((child) => heights.get(child.id) ?? child.height);
    let top = middle - stackedHeight(rooms, between) / 2;
    children.forEach((child, index) => {
      const room = rooms[index] ?? child.height;
      const isRight = side === 'right';
      const x = isRight ? edge + across : edge - across - child.width;
      const level = top + room / 2;
      stack(put(child, x, level), isRight ? x + child.width : x, level, side);
      top += room + between;
    });
  }

  measure(root);
  const middle = place.y + root.height / 2;
  const branches = put(root, place.x, middle);
  const { left = [], right = [] } = Object.groupBy(branches, ({ side }) => side);
  stack(left, place.x, middle, 'left');
  stack(right, place.x + root.width, middle, 'right');
  return { rects, hidden };
}

function stackedHeight(heights: readonly number[], between: number): number {
  const gaps = Math.max(0, heights.length - 1) * between;
  return heights.reduce((sum, height) => sum + height, gaps);
}

/** The id decides between equal ranks, so that everybody sees the same order. */
function compareTopics(a: Topic, b: Topic): number {
  if (a.rank !== b.rank) return a.rank < b.rank ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

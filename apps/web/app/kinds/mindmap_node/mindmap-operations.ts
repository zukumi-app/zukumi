import {
  kinds,
  orderBetween,
  withContent,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import { highestOrder } from '../../connection/adoption';
import { rankBehind, rankMoved, type Entry } from '../ranks';

type Topic = ObjectOf<'mindmap_node'>;
export type Side = Topic['props']['side'];

/** Topics of a branch from top to bottom. Next to the root each side has an order of its own. */
export function topicsOf(branch: Id, view: DocumentView, side?: Side): Entry[] {
  return topicsIn(view)
    .filter(({ props }) => props.branch === branch && (side === undefined || props.side === side))
    .map(({ id, props }) => ({ id, value: { rank: props.rank } }))
    .toSorted((a, b) => compareRanked(a, b));
}

/** A new topic below the others of the given one. A collapsed one opens, or nobody would see it. */
export function addChild(
  topic: Topic,
  id: Id,
  view: DocumentView,
  /** Only the root has two of them. */
  side: Side = sideOf(topic, view),
): Operation[] {
  const siblings = topicsOf(topic.id, view, isRoot(topic) ? side : undefined);
  const rank = rankBehind(siblings, siblings.at(-1)?.id ?? null);
  const created = creationOf(topic, id, view, { branch: topic.id, side, rank });
  if (!topic.props.collapsed) return [created];
  return [{ op: 'set', object: topic.id, props: { collapsed: false } }, created];
}

/** A new topic right below the given one. The root has no neighbours, so it gets a child. */
export function addSibling(topic: Topic, id: Id, view: DocumentView): Operation[] {
  const { branch, side } = topic.props;
  if (branch === null) return addChild(topic, id, view);
  const rank = rankBehind(siblingsOf(topic, view), topic.id);
  return [creationOf(topic, id, view, { branch, side, rank })];
}

export function shiftTopic(topic: Topic, by: -1 | 1, view: DocumentView): Operation | null {
  const rank = rankMoved(siblingsOf(topic, view), topic.id, by);
  return rank === null ? null : { op: 'set', object: topic.id, props: { rank } };
}

/** Where new topics can grow. */
export function growingSides(topic: Topic, view: DocumentView): Side[] {
  return isRoot(topic) ? ['left', 'right'] : [sideOf(topic, view)];
}

/** Topics a branch can hang on to: those of any mind map, except itself and what belongs to it. */
export function branchTargets(topic: Topic, view: DocumentView): Topic[] {
  const own = withContent([topic.id], view);
  return topicsIn(view).filter(({ id }) => !own.has(id) && id !== topic.props.branch);
}

export function hangOn(topic: Topic, target: Topic, view: DocumentView): Operation {
  const side = sideOf(target, view);
  const siblings = topicsOf(target.id, view, isRoot(target) ? side : undefined);
  const rank = rankBehind(siblings, siblings.at(-1)?.id ?? null);
  return { op: 'set', object: topic.id, props: { branch: target.id, side, rank } };
}

/** Only topics right next to the root have a side of their own. */
export function canChangeSide({ props }: Topic, view: DocumentView): boolean {
  const branch = props.branch === null ? undefined : view.get(props.branch);
  return branch?.kind === 'mindmap_node' && branch.props.branch === null;
}

export function changeSide({ id, props }: Topic): Operation {
  const side = props.side === 'left' ? 'right' : 'left';
  return { op: 'set', object: id, props: { side } };
}

function siblingsOf({ props: { branch, side } }: Topic, view: DocumentView): Entry[] {
  if (branch === null) return [];
  const parent = view.get(branch);
  const isNextToRoot = parent?.kind === 'mindmap_node' && parent.props.branch === null;
  return topicsOf(branch, view, isNextToRoot ? side : undefined);
}

/** The side a topic grows to. Further out it follows from the topic next to the root. */
function sideOf(topic: Topic, view: DocumentView): Side {
  const seen = new Set<Id>();
  let current: BoardObject | undefined = view.get(topic.id);
  let side = topic.props.side;
  while (current?.kind === 'mindmap_node' && current.props.branch !== null) {
    if (seen.has(current.id)) break;
    seen.add(current.id);
    ({ side } = current.props);
    current = view.get(current.props.branch);
  }
  return isRoot(topic) ? 'right' : side;
}

function creationOf(
  { props: { x, y, density, color, parent } }: Topic,
  object: Id,
  view: DocumentView,
  place: Pick<Topic['props'], 'branch' | 'side' | 'rank'>,
): CreateOperation {
  const order = orderBetween(highestOrder(view), null);
  const props = { ...kinds.mindmap_node.defaults(), density, color, parent, ...place, x, y };
  return { op: 'create', object, kind: 'mindmap_node', props: { ...props, order } };
}

const isRoot = ({ props }: Topic): boolean => props.branch === null;

function topicsIn(view: DocumentView): Topic[] {
  const topics: Topic[] = [];
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object?.kind === 'mindmap_node') topics.push(object);
  }
  return topics;
}

function compareRanked(a: Ranked, b: Ranked): number {
  const byRank = compare(a.value.rank, b.value.rank);
  return byRank === 0 ? compare(a.id, b.id) : byRank;
}

interface Ranked {
  id: string;
  value: { rank: string };
}

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

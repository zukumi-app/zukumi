import {
  compareInStack,
  kanbanColumn,
  orderBetween,
  type BoardObject,
  type CreateOperation,
  type Id,
  type ChangesOf,
  type ObjectOf,
  type Operation,
  type Point,
  type Rect,
} from '@zukumi/model';
import { changedObject, changedOperation } from '../assembled.ts';
import { centerOf, contains, moved } from '../geometry.ts';
import type { KanbanLayout } from '../kinds/kanban.ts';
import { later } from '../later/index.ts';
import type { SceneView } from '../scene/open-scene.ts';
import { topmostAround, type SceneObject } from '../scene/scene-object.ts';

type Props = Readonly<Record<string, unknown>>;
type Topic = ObjectOf<'mindmap_node'>;
type Card = ObjectOf<'card'>;
type Note = ObjectOf<'note'>;
type NoteChange = ChangesOf<Note>;
type CardChange = ChangesOf<Card>;

/**
 * What it means for cards, notes and topics to be laid down somewhere. A card goes into the column
 * below it or leaves its kanban, a note goes onto the stack below it or leaves its stack, and a topic
 * goes to the one below it or to another place among its neighbours. The operations move the objects,
 * and the scene still shows where they lay before.
 */
export function withPlacesInHolders(
  operations: readonly Operation[],
  scene: SceneView,
  held: readonly Id[],
  by: Point,
): Operation[] {
  const laid: Laid = { scene, together: new Set(held), by };
  const found = scene.layers.filter(({ object }) => laid.together.has(object.id));
  const changes = new Map([
    ...noteChanges(found, laid),
    ...cardChanges(found, laid),
    ...topicChanges(found, laid),
  ]);
  return operations.map((operation) => {
    const change = operation.op === 'set' ? changes.get(operation.object) : undefined;
    if (operation.op !== 'set' || change === undefined) return operation;
    return { ...operation, props: { ...operation.props, ...change } };
  });
}

/** Objects that a person lays down together. */
interface Laid {
  readonly scene: SceneView;
  readonly together: ReadonlySet<Id>;
  /** How far they are away from where the scene shows them. */
  readonly by: Point;
}

function noteChanges(found: readonly SceneObject[], { scene, together, by }: Laid): [Id, Props][] {
  const stacks = stacksIn(scene).filter(({ object }) => !together.has(object.id));
  const changes: [Id, Props][] = [];
  // From bottom to top, so that notes keep the order in which they lie on each other.
  const notes: Note[] = [];
  for (const { object, box, rect } of found) {
    if (object.kind !== 'note' || together.has(object.props.parent ?? '')) continue;
    const middle = centerOf(moved(rect, by));
    const change = noteChange(object, moved(box, by), middle, { scene, together, notes, stacks });
    if (change === null) continue;
    changes.push([object.id, change]);
    notes.push(changedObject(object, change));
  }
  return changes;
}

function cardChanges(found: readonly SceneObject[], { scene, together, by }: Laid): [Id, Props][] {
  const kanbans = kanbansIn(scene, together);
  const changes: [Id, Props][] = [];
  const cards: Card[] = [];
  for (const { object, box, rect } of found.toSorted((a, b) => a.rect.y - b.rect.y)) {
    if (object.kind !== 'card' || together.has(object.props.parent ?? '')) continue;
    const middle = centerOf(moved(rect, by));
    const change = cardChange(object, moved(box, by), middle, { scene, kanbans, cards });
    if (change === null) continue;
    changes.push([object.id, change]);
    cards.push(changedObject(object, change));
  }
  return changes;
}

function topicChanges(found: readonly SceneObject[], { scene, together, by }: Laid): [Id, Props][] {
  return found.flatMap(({ object, rect }): [Id, Props][] => {
    if (object.kind !== 'mindmap_node' || together.has(object.props.branch ?? '')) return [];
    const change = topicChange(object, centerOf(moved(rect, by)), scene);
    return change === null ? [] : [[object.id, change]];
  });
}

/** A new card or note goes into the column or onto the stack below its middle, like any other. */
export function createdInHolder(
  operation: CreateOperation,
  object: BoardObject,
  rect: Rect,
  scene: SceneView,
): CreateOperation {
  return changedOperation(operation, changeWhereCreated(object, rect, scene) ?? {});
}

function changeWhereCreated(object: BoardObject, rect: Rect, scene: SceneView): Props | null {
  const together = new Set<Id>();
  const middle = centerOf(rect);
  if (object.kind === 'card') {
    const kanbans = kanbansIn(scene, together);
    return cardChange(object, rect, middle, { scene, kanbans, cards: [] });
  }
  if (object.kind !== 'note') return null;
  return noteChange(object, rect, middle, { scene, together, notes: [], stacks: stacksIn(scene) });
}

/** Cards that lose their kanban stay where they were seen, not where they once came from. */
export function withPlacesOutside(
  operations: readonly Operation[],
  scene: SceneView,
  gone: ReadonlySet<Id>,
): Operation[] {
  return operations.map((operation) => {
    const object = operation.op === 'set' ? scene.get(operation.object)?.object : undefined;
    if (operation.op !== 'set' || object?.kind !== 'card') return operation;
    const { parent, slot, x, y } = object.props;
    if (slot === null || parent === null || !gone.has(parent)) return operation;
    return { ...operation, props: { ...operation.props, slot: null, x, y } };
  });
}

interface CardSurroundings {
  readonly scene: SceneView;
  readonly kanbans: readonly KanbanBelow[];
  /** Cards that have got their new place already. */
  readonly cards: readonly Card[];
}

interface NoteSurroundings {
  readonly scene: SceneView;
  readonly together: ReadonlySet<Id>;
  /** Notes that have got their new place already. */
  readonly notes: readonly Note[];
  /** On which a note can be laid. Collected once, because many notes can be laid down together. */
  readonly stacks: readonly SceneObject[];
}

function stacksIn({ layers }: SceneView): readonly SceneObject[] {
  return layers.filter(({ object }) => object.kind === 'stack');
}

/** On a closed stack a note comes to lie on top, in an open one between its neighbours. */
function noteChange(
  note: Note,
  place: Point,
  middle: Point,
  { scene, together, notes, stacks }: NoteSurroundings,
): NoteChange | null {
  const below = topmostAround(middle, stacks)?.object;
  if (below?.kind !== 'stack') {
    const { parent } = note.props;
    const isInStack = parent !== null && scene.get(parent)?.object.kind === 'stack';
    return isInStack ? { parent: null, rank: null, x: place.x, y: place.y } : null;
  }
  const laidDown = notes.filter(({ props }) => props.parent === below.id);
  const others = scene.notesIn(below.id).filter(({ id }) => !together.has(id));
  const isAbove = (other: Note): boolean => {
    const rect = scene.get(other.id)?.rect;
    if (below.props.fan === 'closed' || laidDown.includes(other) || rect === undefined)
      return false;
    return centerOf(rect).x > middle.x;
  };
  const sorted = [...others, ...laidDown].sort(compareInStack);
  return { parent: below.id, rank: rankAmong(sorted, isAbove, ({ props }) => props.rank) };
}

function cardChange(
  card: Card,
  place: Point,
  middle: Point,
  { scene, kanbans, cards }: CardSurroundings,
): CardChange | null {
  const below = kanbanAround(middle, kanbans);
  if (below === undefined) {
    const isHeld = card.props.slot !== null && scene.get(card.props.parent ?? '') !== undefined;
    return isHeld ? { parent: null, slot: null, x: place.x, y: place.y } : null;
  }
  const found = columnAround(middle, below, scene, cards);
  if (found === null) return null;
  const { column, others, isAbove } = found;
  const rank = rankAmong(others, isAbove, rankOf);
  return { parent: below.entry.object.id, slot: { column: column.id, rank } };
}

type KanbanEntry = SceneObject & { readonly object: ObjectOf<'kanban'> };

interface KanbanBelow {
  readonly entry: KanbanEntry;
  readonly layout: KanbanLayout;
  /** Those that stay where they are, by column and rank. */
  readonly resting: ReadonlyMap<Id, readonly Card[]>;
}

/** Into which a card can go. Collected once, because many cards can be in the hand together. */
function kanbansIn(scene: SceneView, together: ReadonlySet<Id>): readonly KanbanBelow[] {
  const { layers } = scene;
  const entries = layers.filter(
    (entry): entry is KanbanEntry =>
      entry.object.kind === 'kanban' && !together.has(entry.object.id),
  );
  if (entries.length === 0) return [];
  const { compareSlots, kanbanLayoutOf } = later();
  const cards = layers
    .flatMap(({ object }) => (object.kind === 'card' && !together.has(object.id) ? object : []))
    .sort(compareSlots);
  return entries.map((entry) => {
    const layout = kanbanLayoutOf(entry.object, scene.surroundingsOf(entry));
    const own = cards.filter(({ props }) => props.parent === entry.object.id);
    const resting = new Map(
      layout.columns.map(({ id }) => [id, own.filter(({ props }) => props.slot?.column === id)]),
    );
    return { entry, layout, resting };
  });
}

function kanbanAround(middle: Point, kanbans: readonly KanbanBelow[]): KanbanBelow | undefined {
  return kanbans.findLast(({ entry }) => contains(entry.rect, middle));
}

/** The column of a kanban at a place, with its cards from top to bottom. Null without columns. */
function columnAround(
  middle: Point,
  { entry, layout, resting }: KanbanBelow,
  scene: SceneView,
  cards: readonly Card[],
) {
  const own = middle.x - entry.object.props.x;
  // Between two columns, the one before the gap is meant.
  const isReached = ({ x, width }: KanbanLayout['columns'][number]): boolean =>
    scene.direction === 'rtl' ? own < x + width : own >= x;
  const column = layout.columns.findLast(isReached) ?? layout.columns[0];
  if (column === undefined) return null;
  const stay = resting.get(column.id) ?? [];
  const laidDown = cards.filter(
    ({ props }) => props.parent === entry.object.id && props.slot?.column === column.id,
  );
  const others = laidDown.length === 0 ? stay : [...stay, ...laidDown].sort(later().compareSlots);
  const isAbove = (other: Card): boolean => {
    const rect = scene.get(other.id)?.rect;
    // Cards laid down together keep their order.
    return cards.includes(other) || (rect === undefined ? 0 : centerOf(rect).y) < middle.y;
  };
  return { column, top: layout.cards, others, isAbove };
}

/** A line between two cards of a column, in board units. */
export interface Landing {
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

/** Where cards in the hand would come to lie in a kanban, if they were let go now. */
export function landingsOf(held: ReadonlySet<Id>, by: Point, scene: SceneView): Landing[] {
  const rects = [...held].flatMap((id) => {
    const entry = scene.get(id);
    const isLoose = entry?.object.kind === 'card' && !held.has(entry.object.props.parent ?? '');
    return isLoose ? entry.rect : [];
  });
  // With every movement of the pointer, and mostly there is no card in the hand.
  if (rects.length === 0) return [];
  const kanbans = kanbansIn(scene, held);
  return rects.flatMap((rect): Landing[] => {
    const middle = centerOf(moved(rect, by));
    const kanban = kanbanAround(middle, kanbans);
    if (kanban === undefined) return [];
    const found = columnAround(middle, kanban, scene, []);
    if (found === null) return [];
    const { column, top, others, isAbove } = found;
    const above = scene.get(others.findLast(isAbove)?.id ?? '')?.rect;
    const { x, y, density } = kanban.entry.object.props;
    const { gap } = kanbanColumn[density];
    return [
      {
        at: (above === undefined ? y + top - gap : above.y + above.height) + gap / 2,
        from: x + column.x + gap,
        to: x + column.x + column.width - gap,
      },
    ];
  });
}

function rankOf({ props }: Card): string | null {
  return props.slot?.rank ?? null;
}

function topicChange(topic: Topic, middle: Point, scene: SceneView): Props | null {
  const own = scene.topicsBelow(topic.id);
  const target = scene.layers.findLast(
    ({ object, rect }) =>
      object.kind === 'mindmap_node' &&
      object.id !== topic.id &&
      !own.has(object.id) &&
      contains(rect, middle),
  );
  const { branch } = topic.props;
  const goal = target?.object.id ?? branch;
  const goalEntry = goal === null ? undefined : scene.get(goal);
  // A topic without any other below it simply moves.
  if (goalEntry?.object.kind !== 'mindmap_node') return null;
  const side = middle.x < centerOf(goalEntry.rect).x ? 'left' : 'right';
  const isRoot = goalEntry.object.props.branch === null;
  const siblings = scene.layers
    .flatMap(({ object }) => (object.kind === 'mindmap_node' ? object : []))
    .filter(({ id, props }) => id !== topic.id && props.branch === goal)
    .filter(({ props }) => !isRoot || props.side === side)
    .sort((a, b) => (a.props.rank < b.props.rank ? -1 : 1));
  const isBefore = (other: Topic): boolean => {
    const rect = scene.get(other.id)?.rect;
    // Under another topic it comes last.
    return target !== undefined || rect === undefined || centerOf(rect).y < middle.y;
  };
  const rank = rankAmong(siblings, isBefore, ({ props }) => props.rank);
  return { branch: goal, rank, ...(isRoot && { side }) };
}

/** A rank behind the last one that comes before, and in front of all others. */
function rankAmong<T>(
  sorted: readonly T[],
  comesBefore: (other: T) => boolean,
  rankOfOther: (other: T) => string | null,
): string {
  const index = sorted.findLastIndex(comesBefore);
  const [before, after] = [sorted[index], sorted[index + 1]];
  return orderBetween(
    before === undefined ? null : rankOfOther(before),
    after === undefined ? null : rankOfOther(after),
  );
}

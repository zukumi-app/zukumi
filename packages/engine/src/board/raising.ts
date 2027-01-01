import {
  holderFinder,
  orderBetween,
  type DocumentView,
  type Id,
  type ObjectKind,
  type Point,
} from '@zukumi/model';
import { intersects, moved } from '../geometry.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';

const lyingOnTop: ReadonlySet<ObjectKind> = new Set(['note', 'stack', 'person_figure']);

/**
 * A note or a figure laid down on other objects lies on top of them, as paper does. Strokes stay above the
 * paper they mark. Other kinds keep their layer, because a large shape often is the ground for something
 * else. Only what lies on a held note goes along, or the note would cover it.
 */
export function raisedOrders(
  scene: SceneView,
  document: DocumentView,
  held: readonly SceneObject[],
  by: Point,
): ReadonlyMap<Id, string> {
  // Asking for the layers also numbers them, which everything below relies on.
  const { layers } = scene;
  const sorted = held.toSorted((a, b) => a.layer - b.layer);
  const notes = sorted.filter(({ object }) => lyingOnTop.has(object.kind));
  if (notes.length === 0) return new Map();

  const heldIds = new Set(held.map(({ object }) => object.id));
  const others = layers.filter(({ object }) => object.kind !== 'stroke' && !heldIds.has(object.id));
  const liesOnNote = ({ rect, layer }: SceneObject): boolean =>
    notes.some((note) => note.layer < layer && intersects(note.rect, rect));
  const paper = sorted.filter((entry) => lyingOnTop.has(entry.object.kind) || liesOnNote(entry));
  const holderOf = holdersAfter(scene, document, heldIds, by);
  // Keys only count among objects with the same holder.
  return new Map(
    [...Map.groupBy(paper, holderOf)].flatMap(([holder, group]) => [
      ...raisedWithin(holder, group, { scene, others, by }),
    ]),
  );
}

function raisedWithin(
  holder: Id | null,
  group: readonly SceneObject[],
  {
    scene,
    others,
    by,
  }: { readonly scene: SceneView; readonly others: readonly SceneObject[]; readonly by: Point },
): ReadonlyMap<Id, string> {
  const notes = group.filter(({ object }) => lyingOnTop.has(object.kind));
  const lowest = notes.map(({ object }) => object.props.order).toSorted()[0];
  if (lowest === undefined) return new Map();
  const targets = notes.map(({ rect }) => moved(rect, by));
  let top = lowest;
  for (const { object, rect } of others) {
    const order = orderWithin(holder, object.id, scene);
    if (order === null || order <= top) continue;
    if (targets.some((target) => intersects(target, rect))) top = order;
  }
  if (top === lowest) return new Map();
  const next = nextOrder(top, scene);
  let below = top;
  return new Map(
    group
      .filter(({ object }) => object.props.order <= top)
      .map(({ object }) => {
        below = orderBetween(below, next);
        return [object.id, below] as const;
      }),
  );
}

/** What will hold each object once it lies at its new place. */
function holdersAfter(
  scene: SceneView,
  document: DocumentView,
  held: ReadonlySet<Id>,
  by: Point,
): (entry: SceneObject) => Id | null {
  const holderAt = holderFinder(document, (id) => scene.get(id)?.box.height);
  return ({ object, rect }) => {
    const { parent } = object.props;
    const goesAlong = parent !== null && pathFrom(parent, scene).some(({ id }) => held.has(id));
    return goesAlong ? parent : holderAt(moved(rect, by), held);
  };
}

/**
 * The key that decides whether something in the holder lies above or below the object: its own one, or
 * that of what it lies in. Null if the object lies outside or holds the holder.
 */
function orderWithin(holder: Id | null, id: Id, scene: SceneView): string | null {
  const found = pathFrom(id, scene).find(({ props: { parent } }) =>
    holder === null ? parent === null || scene.get(parent) === undefined : parent === holder,
  );
  return found?.props.order ?? null;
}

/** The object and everything that holds it, from the inside out. */
function pathFrom(id: Id, scene: SceneView): readonly SceneObject['object'][] {
  const path = new Map<Id, SceneObject['object']>();
  for (let next: Id | null = id; next !== null && !path.has(next);) {
    const object: SceneObject['object'] | undefined = scene.get(next)?.object;
    if (object === undefined) break;
    path.set(next, object);
    next = object.props.parent;
  }
  return [...path.values()];
}

/** The lowest key above another one, wherever its object lies. Null if there is none. */
function nextOrder(below: string, { layers }: SceneView): string | null {
  let next: string | null = null;
  for (const { object } of layers) {
    const { order } = object.props;
    if (order > below && (next === null || order < next)) next = order;
  }
  return next;
}

import {
  createdObject,
  movedBy,
  objectSize,
  orderBetween,
  withContent,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
  type ObjectKind,
  type Operation,
  type Point,
} from '@zukumi/model';
import { creationOf } from '../assembled.ts';
import type { ObjectTemplate } from '../contract.ts';
import { intersects, moved, type Size } from '../geometry.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import { lineHeightOf } from '../text/index.ts';

/** The object a template stands for, before the document knows it. */
export function createObject(
  template: ObjectTemplate,
  id: Id,
  at: Point,
  order: string,
): { readonly object: BoardObject; readonly operation: CreateOperation } {
  const operation = creationOf(template, id, { x: at.x, y: at.y, order });
  return { object: createdObject(operation), operation };
}

/** Width of an empty text that grows with its content, in em. */
const EMPTY_TEXT_WIDTH = 4;

/** Text without a chosen width begins small instead of as wide as it may become. */
export function startingSmall(template: ObjectTemplate): ObjectTemplate {
  if (template.kind !== 'text' || template.props.sizing !== 'auto') return template;
  const width = template.props.fontSize * EMPTY_TEXT_WIDTH;
  return { ...template, props: { ...template.props, width } };
}

export function startSizeOf(template: ObjectTemplate): Size {
  const { object } = createObject(template, '', { x: 0, y: 0 }, '');
  const { width, height } = objectSize(object);
  if (height !== 'content') return { width, height };
  return { width, height: object.kind === 'text' ? lineHeightOf(object.props.fontSize) : 0 };
}

/** Objects appear with their middle under the pointer. Text begins there. */
export function placeAround(template: ObjectTemplate, at: Point): Point {
  const { width, height } = startSizeOf(template);
  return { x: template.kind === 'text' ? at.x : at.x - width / 2, y: at.y - height / 2 };
}

export function topOrder(scene: SceneView): string {
  return orderBetween(scene.layers.at(-1)?.object.props.order ?? null, null);
}

/** What frames hold moves along, and so do free ends of connectors. */
export function moveOperations(
  document: DocumentView,
  ids: Iterable<Id>,
  by: Point,
): Extract<Operation, { op: 'set' }>[] {
  return [...withContent(ids, document)].flatMap((id) => {
    const object = document.get(id);
    const props = object === undefined ? {} : movedBy(object, by);
    return Object.keys(props).length === 0 ? [] : [{ op: 'set', object: id, props }];
  });
}

/** The same for objects that a person lays down, with their new layers. */
export function layDownOperations(
  scene: SceneView,
  document: DocumentView,
  ids: readonly Id[],
  by: Point,
): Operation[] {
  const entries = ids.flatMap((id) => scene.get(id) ?? []);
  const orders = raisedOrders(scene, entries, by);
  return moveOperations(document, ids, by).map((operation) => {
    const order = orders.get(operation.object);
    if (order === undefined) return operation;
    return { ...operation, props: { ...operation.props, order } };
  });
}

const lyingOnTop: ReadonlySet<ObjectKind> = new Set(['note', 'stack', 'person_figure']);

/**
 * A note or a figure laid down on other objects lies on top of them, as paper does. Strokes stay above the
 * paper they mark. Other kinds keep their layer, because a large shape often is the ground for something
 * else. Only what lies on a held note goes along, or the note would cover it.
 */
function raisedOrders(
  scene: SceneView,
  held: readonly SceneObject[],
  by: Point,
): ReadonlyMap<Id, string> {
  // Asking for the layers also numbers them, which everything below relies on.
  const { layers } = scene;
  const heldIds = new Set(held.map(({ object }) => object.id));
  const sorted = held.toSorted((a, b) => a.layer - b.layer);
  const notes = sorted.filter(({ object }) => lyingOnTop.has(object.kind));
  const [lowest] = notes;
  if (lowest === undefined) return new Map();

  const targets = notes.map(({ rect }) => moved(rect, by));
  const highest = layers.findLast(
    ({ object, rect, layer }) =>
      layer > lowest.layer &&
      object.kind !== 'stroke' &&
      !heldIds.has(object.id) &&
      targets.some((target) => intersects(target, rect)),
  );
  if (highest === undefined) return new Map();
  const liesOnNote = ({ rect, layer }: SceneObject): boolean =>
    notes.some((note) => note.layer < layer && intersects(note.rect, rect));
  const top = orderWithHolders(highest, scene);
  const raised = sorted.filter(
    (entry) =>
      entry.layer >= lowest.layer &&
      entry.object.props.order <= top &&
      (lyingOnTop.has(entry.object.kind) || liesOnNote(entry)),
  );
  const next = nextOrder(top, scene);
  let below = top;
  return new Map(
    raised.map(({ object }) => {
      below = orderBetween(below, next);
      return [object.id, below] as const;
    }),
  );
}

/**
 * The highest key of an object and of everything that holds it. Keys only count among objects with the
 * same holder, and nobody knows yet whether a note will belong to the frame it is laid on.
 */
function orderWithHolders({ object }: SceneObject, scene: SceneView): string {
  const seen = new Set<Id>();
  let highest = object.props.order;
  let holder = object.props.parent;
  while (holder !== null && !seen.has(holder)) {
    seen.add(holder);
    const props = scene.get(holder)?.object.props;
    if (props === undefined) break;
    if (props.order > highest) highest = props.order;
    holder = props.parent;
  }
  return highest;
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

import {
  completeObject,
  emptyTextField,
  kinds,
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
import type { ObjectTemplate } from '../contract.ts';
import { intersects, moved, type Size } from '../geometry.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene.ts';
import { lineHeightOf } from '../text/index.ts';

/** The object a template stands for, before the document knows it. */
export function createObject(
  template: ObjectTemplate,
  id: Id,
  at: Point,
  order: string,
): { object: BoardObject; operation: CreateOperation } {
  const props = { ...template.props, x: at.x, y: at.y, order };
  const fields = kinds[template.kind].textFields;
  // Template and properties are of the same kind, which the compiler cannot follow through the copy.
  const operation = { op: 'create', object: id, kind: template.kind, props } as CreateOperation;
  const object = completeObject({
    id,
    kind: template.kind,
    props: template.kind === 'note' ? { ...props, author: null } : props,
    texts: Object.fromEntries(fields.map((field) => [field, emptyTextField(id)])),
    createdSeq: 0,
    changedSeqs: {},
  } as BoardObject);
  return { object, operation };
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

/** Fine enough for every zoom, and short in the document. */
export function rounded(value: number): number {
  return Math.round(value * 1000) / 1000;
}

const lyingOnTop: ReadonlySet<ObjectKind> = new Set(['note', 'stack', 'person_figure']);

/**
 * A note or a figure laid down on other objects lies on top of them, as paper does. Other kinds keep their
 * layer, because a large shape often is the ground for something else.
 */
function raisedOrders(
  scene: SceneView,
  held: readonly SceneObject[],
  by: Point,
): ReadonlyMap<Id, string> {
  const { layers } = scene;
  const heldIds = new Set(held.map(({ object }) => object.id));
  const notes = held
    .filter(({ object }) => lyingOnTop.has(object.kind))
    .sort((a, b) => a.layer - b.layer);
  const [lowest] = notes;
  if (lowest === undefined) return new Map();

  const targets = notes.map(({ rect }) => moved(rect, by));
  const highest = layers.findLast(
    ({ object, rect, layer }) =>
      layer > lowest.layer &&
      !heldIds.has(object.id) &&
      targets.some((target) => intersects(target, rect)),
  );
  if (highest === undefined) return new Map();
  const above = layers.slice(highest.layer + 1).find(({ object }) => !heldIds.has(object.id));
  let below = highest.object.props.order;
  return new Map(
    notes.map(({ object }) => {
      below = orderBetween(below, above?.object.props.order ?? null);
      return [object.id, below] as const;
    }),
  );
}

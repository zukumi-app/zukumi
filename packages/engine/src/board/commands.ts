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
  type Operation,
  type Point,
} from '@zukumi/model';
import { creationOf } from '../assembled.ts';
import type { ObjectTemplate } from '../contract.ts';
import type { Size } from '../geometry.ts';
import type { SceneView } from '../scene/open-scene.ts';
import { lineHeightOf } from '../text/index.ts';
import { raisedOrders } from './raising.ts';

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
  const orders = raisedOrders(scene, document, entries, by);
  return moveOperations(document, ids, by).map((operation) => {
    const order = orders.get(operation.object);
    if (order === undefined) return operation;
    return { ...operation, props: { ...operation.props, order } };
  });
}

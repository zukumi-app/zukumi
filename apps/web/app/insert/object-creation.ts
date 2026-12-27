import type { ObjectTemplate } from '@zukumi/engine';
import {
  holderAt,
  newObject,
  objectSize,
  orderBetween,
  type BoardObject,
  type CreatableKind,
  type CreateOperation,
  type DocumentView,
  type Id,
  type Point,
} from '@zukumi/model';
import { highestOrder } from '../connection/adoption';

interface Size {
  readonly width: number;
  readonly height: number;
}

type Measure = (object: BoardObject) => Size;

/** A new object above everything else, held by the frame it lies in. */
export function creationAt(
  { kind, props }: ObjectTemplate,
  object: Id,
  corner: Point,
  view: DocumentView,
  measure: Measure = estimatedSize,
): CreateOperation {
  const place = { x: Math.round(corner.x), y: Math.round(corner.y) };
  const order = orderBetween(highestOrder(view), null);
  // Kind and properties come from the same template, only the compiler loses their connection.
  const creation = { op: 'create', object, kind, props: { ...props, ...place, order } };
  const box = { ...place, ...sizeOf(creation as CreateOperation, measure) };
  const parent = holderAt(box, new Set([object]), view);
  return { ...creation, props: { ...creation.props, parent } } as CreateOperation;
}

/** The same at a place that depends on how large the object is. */
export function creationOf(
  template: ObjectTemplate<CreatableKind>,
  object: Id,
  view: DocumentView,
  placeFor: (size: Size) => Point,
  measure: Measure = estimatedSize,
): CreateOperation {
  const size = sizeOf(creationAt(template, object, { x: 0, y: 0 }, view), measure);
  return creationAt(template, object, placeFor(size), view, measure);
}

/** Where an object begins that lies around a point. */
export function around({ x, y }: Point): (size: Size) => Point {
  return ({ width, height }) => ({ x: x - width / 2, y: y - height / 2 });
}

function sizeOf(creation: CreateOperation, measure: Measure): Size {
  const object = newObject(creation, null, 0);
  if (object === null) throw new Error(`The template for ${creation.kind} is not valid`);
  return measure(object);
}

/** Without the canvas nobody knows how high a text is, so it counts as wide as high. */
function estimatedSize(object: BoardObject): Size {
  const { width, height } = objectSize(object);
  return { width, height: height === 'content' ? width : height };
}

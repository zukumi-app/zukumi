import type { ObjectTemplate } from '@zukumi/engine';
import {
  creationOf as creationFrom,
  holderAt,
  newObject,
  objectSize,
  orderBetween,
  type BoardObject,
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

/** What a new object has to fit into. */
interface Surroundings {
  readonly view: DocumentView;
  readonly measure?: Measure;
}

/** A new object above everything else, held by the frame it lies in. */
export function creationAt(
  template: ObjectTemplate,
  object: Id,
  corner: Point,
  { view, measure = estimatedSize }: Surroundings,
): CreateOperation {
  const place = { x: Math.round(corner.x), y: Math.round(corner.y) };
  const order = orderBetween(highestOrder(view), null);
  const size = sizeOf(creationFrom(template, object, { ...place, order }), measure);
  const parent = holderAt({ ...place, ...size }, new Set([object]), view);
  return creationFrom(template, object, { ...place, order, parent });
}

/** The same at a place that depends on how large the object is. */
export function creationOf(
  template: ObjectTemplate,
  object: Id,
  placeFor: (size: Size) => Point,
  surroundings: Surroundings,
): CreateOperation {
  const { view, measure = estimatedSize } = surroundings;
  const size = sizeOf(creationAt(template, object, { x: 0, y: 0 }, { view }), measure);
  return creationAt(template, object, placeFor(size), surroundings);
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

import {
  changedObject,
  newObject,
  orderBetween,
  type BoardObject,
  type DocumentView,
  type Id,
  type Point,
} from '@zukumi/model';
import { highestOrder } from '../connection/adoption';
import { cornerAround, creationOfFigure, type Placed } from './figure-operations';

/** A figure that never comes to the board. */
export function inHand(person: Id, at: Point, view: DocumentView): BoardObject | null {
  const place = { ...cornerAround(at), parent: null };
  const order = orderBetween(highestOrder(view), null);
  return newObject(creationOfFigure('figure-in-hand', person, place, order), null, 0);
}

/** The figure as it will be once it is put down. */
export function asShown({ operation }: Placed, view: DocumentView): BoardObject | null {
  if (operation.op === 'create') return newObject(operation, null, 0);
  const before = view.get(operation.object);
  return before === undefined ? null : changedObject(before, operation.props);
}

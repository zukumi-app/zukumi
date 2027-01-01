import {
  newObject,
  orderBetween,
  type BoardObject,
  type DocumentView,
  type Id,
  type Point,
} from '@zukumi/model';
import { highestOrder } from '../connection/adoption';
import { cornerAround, creationOfFigure } from './figure-operations';

/** A figure that never comes to the board. */
export function inHand(person: Id, at: Point, view: DocumentView): BoardObject | null {
  const place = { ...cornerAround(at), parent: null };
  const order = orderBetween(highestOrder(view), null);
  return newObject(creationOfFigure('figure-in-hand', person, place, order), null, 0);
}

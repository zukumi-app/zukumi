import {
  holderAt,
  labelsOf,
  newObject,
  objectSize,
  orderBetween,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
  type NoteProps,
  type ObjectOf,
  type Point,
} from '@zukumi/model';
import { highestOrder } from '../connection/adoption';

type Note = ObjectOf<'note'>;

/** A new note with the look of the last one, held by whatever it lies in. */
export function noteAfter(
  from: Note,
  object: Id,
  place: Point,
  view: DocumentView,
): CreateOperation {
  const { width, height } = objectSize(from);
  const box = { ...place, width, height: height === 'content' ? width : height };
  const props = {
    ...place,
    ...lookOf(from.props),
    order: orderBetween(highestOrder(view), null),
    parent: holderAt(box, new Set([object]), view),
  };
  return { op: 'create', object, kind: 'note', props };
}

/** The same as a draft that nobody else sees yet. */
export function draftAfter(from: Note, place: Point, view: DocumentView): BoardObject | null {
  const order = orderBetween(highestOrder(view), null);
  const props = { ...place, ...lookOf(from.props), order };
  return newObject({ op: 'create', object: crypto.randomUUID(), kind: 'note', props }, null, 0);
}

/** What the next note has in common with the one before. */
function lookOf(props: NoteProps): Pick<NoteProps, 'format' | 'scale' | 'color'> {
  const { format, scale, color } = props;
  const labels = labelsOf(props).map(({ id, value }) => [`labels/${id}`, value] as const);
  return { format, scale, color, ...Object.fromEntries(labels) };
}

import {
  holderAt,
  kinds,
  newObject,
  orderBetween,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
  type Rect,
} from '@zukumi/model';
import type { StoredImage } from '@zukumi/model/service';
import { highestOrder } from '../connection/adoption';
import { coveringPart } from './picture-place';
import type { WaitingPicture } from './waiting-picture';

/** Puts a stored picture on the board, above everything else. */
export function imageCreation(
  object: Id,
  box: Rect,
  { id: media, width, height }: StoredImage,
  view: DocumentView,
): CreateOperation {
  return {
    op: 'create',
    object,
    kind: 'image',
    props: {
      ...kinds.image.defaults(),
      ...box,
      media,
      natural: { width, height },
      order: orderBetween(highestOrder(view), null),
      parent: holderAt(box, new Set([object]), view),
    },
  };
}

/** Another picture in the same frame. What the old one showed says nothing about the new one. */
export function imageReplacement(
  { id: object, props }: ObjectOf<'image'>,
  { id: media, ...natural }: StoredImage,
): Operation {
  const crop = coveringPart(natural, props);
  return { op: 'set', object, props: { media, natural, crop, alternative: '' } };
}

/** The picture as it will look, while it is on its way. */
export function waitingImage(
  { media, size, target }: WaitingPicture,
  view: DocumentView,
): BoardObject | null {
  const stored = { id: media, ...size };
  if (target.type === 'new') {
    return newObject(imageCreation(target.object, target.box, stored, view), null, 0);
  }
  const object = view.get(target.object);
  if (object?.kind !== 'image') return null;
  const crop = coveringPart(size, object.props);
  return { ...object, props: { ...object.props, media, natural: size, crop } };
}

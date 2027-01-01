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
} from '@zukumi/model';
import type { StoredImage } from '@zukumi/model/service';
import { highestOrder } from '../connection/adoption';
import { coveringPart } from './picture-place';
import type { PictureTarget, WaitingPicture } from './waiting-picture';

type NewPicture = Omit<Extract<PictureTarget, { type: 'new' }>, 'type'>;

/** Puts a stored picture on the board, above everything else unless it had a place before. */
export function imageCreation(
  picture: NewPicture,
  { id: media, width, height }: StoredImage,
  view: DocumentView,
): CreateOperation {
  const { object, box, props } = picture;
  return {
    op: 'create',
    object,
    kind: 'image',
    props: {
      ...(props ?? kinds.image.defaults()),
      ...box,
      media,
      natural: { width, height },
      order: props?.order ?? orderBetween(highestOrder(view), null),
      parent: parentFor(picture, view),
    },
  };
}

/** What held it before, as long as that is there. */
function parentFor({ object, box, props }: NewPicture, view: DocumentView): Id | null {
  if (props?.parent === null) return null;
  if (props !== undefined && view.get(props.parent) !== undefined) return props.parent;
  return holderAt(box, new Set([object]), view);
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
    return newObject(imageCreation(target, stored, view), null, 0);
  }
  const object = view.get(target.object);
  if (object?.kind !== 'image') return null;
  const crop = coveringPart(size, object.props);
  return { ...object, props: { ...object.props, media, natural: size, crop } };
}

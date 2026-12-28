import type { DocumentView, Id, QueuedTransaction, RejectedResult } from '@zukumi/model';
import type { MissingPicture } from '../media/picture-uploads';

interface PictureUse {
  readonly media: Id;
  readonly object: Id;
  readonly isNew: boolean;
}

export interface PictureInView extends MissingPicture {
  readonly isDeleted: boolean;
}

/** Whether a change that names the picture is among the given ones. */
export function namesPicture(changes: readonly QueuedTransaction[], media: Id): boolean {
  return changes.some((queued) => picturesIn(queued).some((picture) => picture.media === media));
}

/** The pictures of every waiting change, where the person sees them now. */
export function picturesInView(
  pending: readonly QueuedTransaction[],
  view: DocumentView,
): Map<Id, PictureInView[]> {
  const inView = ({ isNew, ...picture }: PictureUse): PictureInView => {
    const image = view.get(picture.object);
    if (image?.kind !== 'image') return { ...picture, box: null, isDeleted: true };
    const { x, y, width, height } = image.props;
    return { ...picture, box: isNew ? { x, y, width, height } : null, isDeleted: false };
  };
  return new Map(pending.map((queued) => [queued.transaction.id, picturesIn(queued).map(inView)]));
}

/** The server names one object, but refuses the whole change. */
export function refusedPictures(
  rejected: readonly RejectedResult[],
  pictures: ReadonlyMap<Id, PictureInView[]>,
): PictureInView[] {
  return rejected.flatMap(({ reason, transaction, object }) => {
    const together = pictures.get(transaction) ?? [];
    const isPicture = together.some((picture) => picture.object === object);
    return reason === 'invalid' && isPicture ? together : [];
  });
}

/** Pictures a change puts on the board, with their objects. */
function picturesIn({ transaction }: QueuedTransaction): PictureUse[] {
  return transaction.operations.flatMap((operation) => {
    if (operation.op !== 'create' && operation.op !== 'set') return [];
    const media = mediaOf(operation.props);
    if (typeof media !== 'string') return [];
    return [{ media, object: operation.object, isNew: operation.op === 'create' }];
  });
}

function mediaOf(props: object): unknown {
  return 'media' in props ? props.media : undefined;
}

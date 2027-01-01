import type { DocumentView, Id, QueuedTransaction, RejectedResult } from '@zukumi/model';
import type { MissingPicture } from '../media/picture-uploads';

interface PictureUse {
  readonly media: Id;
  readonly object: Id;
  readonly isNew: boolean;
  readonly unnamedBy?: Id;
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
    if (!isNew) return { ...picture, box: null, isDeleted: false };
    return { ...picture, box: { x, y, width, height }, props: image.props, isDeleted: false };
  };
  return new Map(pending.map((queued) => [queued.transaction.id, picturesIn(queued).map(inView)]));
}

/** The server names one object, but refuses the whole change. Others can show the same picture. */
export function refusedPictures(
  rejected: readonly RejectedResult[],
  pictures: ReadonlyMap<Id, PictureInView[]>,
): PictureInView[] {
  return rejected.flatMap(({ reason, transaction, object }) => {
    const together = pictures.get(transaction) ?? [];
    const media = together.find((picture) => picture.object === object)?.media;
    return reason === 'invalid' ? together.filter((picture) => picture.media === media) : [];
  });
}

/**
 * What the server has refused only because it came together with a missing picture. Without that picture
 * it can go once more, and other missing pictures show with the next answer.
 */
export function refusedAlong(
  pending: readonly QueuedTransaction[],
  rejected: readonly RejectedResult[],
  missing: readonly PictureInView[],
): Pick<QueuedTransaction, 'transaction' | 'texts'>[] {
  const pictures = new Set(missing.map(({ object }) => object));
  const refused = new Set(
    rejected
      .filter(({ object = '' }) => pictures.has(object))
      .map(({ transaction }) => transaction),
  );
  return pending.flatMap(({ transaction, texts }) => {
    const operations = transaction.operations.filter(({ object }) => !pictures.has(object));
    if (!refused.has(transaction.id) || operations.length === 0) return [];
    return [{ transaction: { ...transaction, operations }, texts }];
  });
}

/** Pictures a change puts on the board, with their objects. */
export function picturesIn({ transaction }: QueuedTransaction): PictureUse[] {
  const { operations, unnamedBy } = transaction;
  const madeIn = unnamedBy === undefined ? {} : { unnamedBy };
  return operations.flatMap((operation) => {
    if (operation.op !== 'create' && operation.op !== 'set') return [];
    const media = mediaOf(operation.props);
    if (typeof media !== 'string') return [];
    return [{ media, object: operation.object, isNew: operation.op === 'create', ...madeIn }];
  });
}

function mediaOf(props: object): unknown {
  return 'media' in props ? props.media : undefined;
}

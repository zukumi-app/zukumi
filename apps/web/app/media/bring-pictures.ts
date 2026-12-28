import type { BoardObject, Id } from '@zukumi/model';
import type { StoredImage } from '@zukumi/model/service';

export interface PictureTransfer {
  /** Loads a picture of the board the objects come from. */
  load: (media: Id) => Promise<Blob>;
  /** Stores it for the board they go to. */
  store: (media: Id, picture: Blob) => Promise<StoredImage>;
  newId: () => Id;
}

/**
 * Pictures belong to one board, so copies on another one need pictures of their own. Those that
 * cannot be brought along are left out.
 */
export async function bringPictures(
  objects: readonly BoardObject[],
  { load, store, newId }: PictureTransfer,
): Promise<{ objects: BoardObject[]; missing: number }> {
  const media = new Set(
    objects.flatMap(({ kind, props }) => (kind === 'image' ? props.media : [])),
  );
  const brought = new Map<Id, Id>();
  // One after the other, because the server takes only a few of one person at the same time.
  for (const id of media) {
    try {
      const { id: own } = await store(newId(), await load(id));
      brought.set(id, own);
    } catch {
      // Counted below, because the person has to know.
    }
  }
  const found = objects.flatMap((object): BoardObject[] => {
    if (object.kind !== 'image') return [object];
    const own = brought.get(object.props.media);
    return own === undefined ? [] : [{ ...object, props: { ...object.props, media: own } }];
  });
  return { objects: found, missing: objects.length - found.length };
}

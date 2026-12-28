import type { BoardObject, Id } from '@zukumi/model';
import { requestFile } from '../api/request';
import type { Clip } from '../clipboard/board-clip';
import { picturePath } from './picture-source';
import type { bringPictures } from './bring-pictures';
import { withPatience } from './patience';
import { uploadPicture } from './upload';

export interface BringingPorts {
  /** The board that gets the pictures. */
  readonly board: Id;
  readonly bringPictures: typeof bringPictures;
  /** Pictures that cannot be copied from another board. */
  missing: (count: number) => void;
}

/** Objects of another board, with pictures that belong to this one. */
export async function bringClip(
  clip: Clip,
  { board, bringPictures: bring, missing: report }: BringingPorts,
): Promise<readonly BoardObject[]> {
  const { signal } = new AbortController();
  const { objects, missing } = await bring(clip.objects, {
    load: (media) => requestFile(picturePath(clip.board, media), signal),
    store: (media, blob) =>
      withPatience(
        () => uploadPicture(board, media, blob, { signal, onProgress: () => undefined }),
        signal,
      ),
    newId: () => crypto.randomUUID(),
  });
  if (missing > 0) report(missing);
  return objects;
}

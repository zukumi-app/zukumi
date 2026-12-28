import type { ShallowRef } from 'vue';
import type { BoardQueuePorts } from './board-queue';
import type { PictureUpload, UploadPorts } from './picture-uploads';
import { placePicture, showWaiting } from './place-picture';
import { uploadPicture } from './upload';
import type { PictureStorage } from './waiting-picture';

export function uploadPorts(
  { board, mayAdd, deskOf, storageFailed }: BoardQueuePorts,
  storage: PictureStorage,
  uploads: ShallowRef<readonly PictureUpload[]>,
): UploadPorts {
  return {
    storage,
    send: ({ media, blob }, options) => uploadPicture(board, media, blob, options),
    place: (picture, stored, refused) => {
      const desk = deskOf();
      if (desk === null || !mayAdd.value) return null;
      return placePicture(desk, picture, { stored, refused });
    },
    changed: (changed) => {
      uploads.value = changed;
      showWaiting(deskOf(), changed);
    },
    storageFailed,
  };
}

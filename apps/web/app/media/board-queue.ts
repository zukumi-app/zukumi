import type { Id } from '@zukumi/model';
import { shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import type { PictureDesk } from './picture-desk';
import type * as queueTools from './picture-queue';
import type { MissingPicture, PictureUpload, PictureUploads } from './picture-uploads';
import type { PreparedPicture } from './prepare-picture';
import type { PictureTarget } from './waiting-picture';

type QueueTools = typeof queueTools;

export interface BoardQueuePorts {
  readonly board: Id;
  readonly person: Id;
  readonly mayAdd: ComputedRef<boolean>;
  loadQueue: () => Promise<QueueTools>;
  /** `null` until the board is open. */
  deskOf: () => PictureDesk | null;
  /** Pictures can no longer be kept for later. */
  storageFailed: () => void;
}

export interface BoardQueue {
  readonly uploads: Readonly<ShallowRef<readonly PictureUpload[]>>;
  /** `null` until its code is there. */
  current: () => PictureUploads | null;
  begin: () => Promise<void>;
  /** Waits until the queue has begun. */
  send: (picture: PreparedPicture, target: PictureTarget) => Promise<void>;
  sendAgain: (picture: MissingPicture) => Promise<boolean>;
  forFailed: (act: (media: Id) => void) => void;
  close: () => void;
}

/** The pictures of a board on their way to the server. Its code is only loaded with the board. */
export function boardQueue(ports: BoardQueuePorts): BoardQueue {
  const uploads = shallowRef<readonly PictureUpload[]>([]);
  const begun = Promise.withResolvers<PictureUploads>();
  let queue: PictureUploads | null = null;
  let isClosed = false;

  async function begin(): Promise<void> {
    const tools = await ports.loadQueue();
    const storage = await tools.openBrowserPictures(ports.person, ports.board).catch(() => {
      ports.storageFailed();
      return tools.noPictureStorage;
    });
    if (isClosed) {
      storage.close();
      return;
    }
    queue = new tools.PictureUploads(tools.uploadPorts(ports, storage, uploads));
    void queue.start();
    begun.resolve(queue);
  }

  return {
    uploads,
    current: () => queue,
    begin,
    send: async ({ blob, size }, target) => {
      const uploading = await begun.promise;
      await uploading.add({ media: crypto.randomUUID(), blob, size, target, addedAt: Date.now() });
    },
    sendAgain: async (picture) => {
      // Without a pause, because the refused change no longer protects the picture here.
      const uploading = queue ?? (await begun.promise);
      return uploading.sendAgain(picture);
    },
    forFailed: (act) => {
      for (const { status, picture } of uploads.value) if (status === 'failed') act(picture.media);
    },
    close: () => {
      isClosed = true;
      queue?.stop();
    },
  };
}

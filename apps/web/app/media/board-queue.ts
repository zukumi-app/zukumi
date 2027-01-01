import type { Id } from '@zukumi/model';
import { shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import { LatePictures } from './late-pictures';
import type { PictureDesk } from './picture-desk';
import type * as queueTools from './picture-queue';
import type { MissingPicture, PictureUpload, PictureUploads } from './picture-uploads';
import type { PreparedPicture } from './prepare-picture';
import type { PictureStorage, PictureTarget } from './waiting-picture';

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
  /** Waits until the queue has begun. With the board closed the picture is kept for the next visit. */
  send: (picture: PreparedPicture, target: PictureTarget) => Promise<void>;
  sendAgain: (picture: MissingPicture) => Promise<boolean>;
  forFailed: (act: (media: Id) => void) => void;
  /** The session is over, perhaps before the queue has begun. */
  pause: () => void;
  resume: () => void;
  /** Takes what is still being added, which can arrive afterwards. */
  close: (adding: Promise<void>) => void;
}

/** The pictures of a board on their way to the server. Its code is only loaded with the board. */
export function boardQueue(ports: BoardQueuePorts): BoardQueue {
  const uploads = shallowRef<readonly PictureUpload[]>([]);
  const begun = Promise.withResolvers<PictureUploads>();
  const late = new LatePictures(ports);
  let queue: PictureUploads | null = null;
  let isClosed = false;
  let isPaused = false;

  async function begin(): Promise<void> {
    const tools = await ports.loadQueue();
    const storage = await openStorage(tools, ports);
    if (isClosed) {
      storage.close();
      return;
    }
    queue = new tools.PictureUploads(tools.uploadPorts(ports, storage, uploads));
    if (isPaused) queue.pause();
    void queue.start();
    begun.resolve(queue);
  }

  return {
    uploads,
    current: () => queue,
    begin,
    send: sendWith(begun.promise, late),
    sendAgain: async (picture) => {
      // Without a pause, because the refused change no longer protects the picture here.
      const uploading = queue ?? (await begun.promise);
      return uploading.sendAgain(picture);
    },
    forFailed: (act) => {
      for (const { status, picture } of uploads.value) if (status === 'failed') act(picture.media);
    },
    pause: () => {
      isPaused = true;
      queue?.pause();
    },
    resume: () => {
      isPaused = false;
      queue?.resume();
    },
    close: (adding) => {
      isClosed = true;
      queue?.stop();
      late.expect(adding);
    },
  };
}

function openStorage(
  { openBrowserPictures, noPictureStorage }: QueueTools,
  { person, board, storageFailed }: BoardQueuePorts,
): Promise<PictureStorage> {
  return openBrowserPictures(person, board).catch(() => {
    storageFailed();
    return noPictureStorage;
  });
}

function sendWith(begun: Promise<PictureUploads>, late: LatePictures): BoardQueue['send'] {
  return ({ blob, size }, target) => {
    const picture = { media: crypto.randomUUID(), blob, size, target, addedAt: Date.now() };
    return late.keepUnless(
      begun.then((uploading) => uploading.add(picture)),
      picture,
    );
  };
}

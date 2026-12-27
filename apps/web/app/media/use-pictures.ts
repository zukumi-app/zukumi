import {
  can,
  type BoardObject,
  type Id,
  type ObjectOf,
  type Point,
  type Rect,
  type StoredImage,
} from '@zukumi/model';
import { computed, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import { requestFile } from '../api/request';
import type { Desk } from '../board/desk';
import type { Clip } from '../clipboard/board-clip';
import type { SessionState } from '../connection/board-session';
import { untilLoaded, type AskAgain } from '../loading/retry';
import { roomForBar } from '../selection/bar-place';
import { forgetMemory } from '../session/tab-memory';
import { chooseFiles } from './choose-files';
import { picturePath, PictureSource } from './picture-source';
import type { MissingPicture, PictureUpload, PictureUploads } from './picture-uploads';
import type { PictureProblem, PreparedPicture, Size } from './prepare-picture';
import type { PictureTarget, WaitingPicture } from './waiting-picture';

export interface PictureSurroundings {
  readonly board: Id;
  readonly person: Id;
  readonly canvasSize: Readonly<Ref<Size>>;
  readonly sessionState: Readonly<ShallowRef<SessionState | null>>;
  refused(problem: PictureProblem): void;
  /** Pictures that cannot be copied from another board. */
  missing(count: number): void;
  /** Pictures can no longer be kept for later. */
  storageFailed(): void;
  /** The code for it could not be loaded. */
  readonly askAgain: AskAgain;
}

export interface Pictures {
  readonly uploads: Readonly<ShallowRef<readonly PictureUpload[]>>;
  /** Files that are still being made smaller. */
  readonly preparing: Readonly<ShallowRef<number>>;
  readonly mayAdd: ComputedRef<boolean>;
  /** Loads a picture of the board, also one that is still on its way. */
  load(media: Id): Promise<ImageBitmap>;
  /** Objects look different now or are gone. */
  changed(ids: ReadonlySet<Id>): void;
  /** Continues with what an earlier visit has left. */
  begin(desk: Desk): Promise<void>;
  /** Adds pictures around a point, or on free space. */
  add(files: readonly Blob[], at: Point | null): Promise<void>;
  /** Objects of another board, with pictures that belong to this one. */
  bring(clip: Clip): Promise<readonly BoardObject[]>;
  choose(): void;
  replace(image: ObjectOf<'image'>): void;
  retry(): void;
  /** The server has a picture no longer. False if it is not here either. */
  sendAgain(picture: MissingPicture): Promise<boolean>;
  discard(): void;
  close(): void;
}

const loadTools = () => import('./picture-tools');
const loadQueue = () => import('./picture-queue');
type QueueTools = Awaited<ReturnType<typeof loadQueue>>;

/** Brings pictures onto a board: from files, the clipboard or another window. */
export function usePictures(surroundings: PictureSurroundings): Pictures {
  const { board, person, canvasSize, sessionState } = surroundings;
  const uploads = shallowRef<readonly PictureUpload[]>([]);
  const preparing = shallowRef(0);
  const mayAdd = computed(() => can(sessionState.value?.right ?? 'none', 'edit_objects'));
  const source = new PictureSource(
    board,
    (media) => uploads.value.find(({ picture }) => picture.media === media)?.picture.blob,
    shownPictures,
  );
  let desk: Desk | null = null;
  let queue: PictureUploads | null = null;
  const begun = Promise.withResolvers<PictureUploads>();
  let isClosed = false;

  /** Everything the person may see right now. */
  function shownPictures(): ReadonlySet<Id> | null {
    const view = desk?.session?.view;
    if (view === undefined) return null;
    const shown = new Set<Id>();
    for (const id of view.ids()) {
      const object = view.get(id);
      if (object?.kind === 'image') shown.add(object.props.media);
    }
    return shown;
  }

  async function begin(opened: Desk): Promise<void> {
    desk = opened;
    const tools = await untilLoaded(loadQueue, surroundings.askAgain)();
    const storage = await tools.openBrowserPictures(person, board).catch(() => {
      surroundings.storageFailed();
      return tools.noPictureStorage;
    });
    if (isClosed) {
      storage.close();
      return;
    }
    queue = new tools.PictureUploads({
      storage,
      send: ({ media, blob }, options) => tools.uploadPicture(board, media, blob, options),
      place: (...placed) => place(tools, ...placed),
      changed: (changed) => {
        uploads.value = changed;
        showWaiting(tools);
      },
      storageFailed: () => {
        surroundings.storageFailed();
      },
    });
    void queue.start();
    begun.resolve(queue);
  }

  /** Everybody sees the picture from now on. */
  function place(
    { imageCreation, imageReplacement }: QueueTools,
    { media, target }: WaitingPicture,
    stored: StoredImage,
    refused: readonly PictureTarget[],
  ): boolean {
    const session = desk?.session;
    if (desk === null || !session || !mayAdd.value) return false;
    // An earlier visit has put it there, only the answer is missing.
    if (refused.length === 0 && session.isWaitingFor(media)) return true;
    const { view } = session;
    for (const goal of refused.length === 0 ? [target] : refused) {
      const object = view.get(goal.object);
      if (goal.type === 'new' && object === undefined) {
        const creation = imageCreation(goal.object, goal.box, stored, view);
        const isIdle = desk.engineState?.selection.length === 0;
        desk.perform([creation], isIdle ? [goal.object] : undefined);
      } else if (goal.type === 'replace' && object?.kind === 'image') {
        desk.perform([imageReplacement(object, stored)]);
      }
    }
    return true;
  }

  function showWaiting({ waitingImage }: QueueTools): void {
    const view = desk?.session?.view;
    if (view === undefined) return;
    const waiting = uploads.value
      .map(({ picture }) => waitingImage(picture, view))
      .filter((image) => image !== null);
    desk?.preview('pictures', waiting);
  }

  async function prepared(file: Blob): Promise<PreparedPicture | null> {
    preparing.value += 1;
    const { browserCodec, PictureError, preparePicture } = await loadTools();
    try {
      return await preparePicture(file, browserCodec);
    } catch (error) {
      surroundings.refused(error instanceof PictureError ? error.code : 'unreadable');
      return null;
    } finally {
      preparing.value -= 1;
    }
  }

  async function add(files: readonly Blob[], at: Point | null): Promise<void> {
    if (!mayAdd.value) return;
    const { rowsFrom, startSize } = await loadTools();
    let place: ((size: Size) => Rect) | null = at === null ? null : rowsFrom(at);
    for (const file of files) {
      const picture = await prepared(file);
      const view = desk?.engine.camera.view;
      if (picture === null || desk === null || view === undefined) continue;
      const { width, height } = canvasSize.value;
      const size = startSize(picture.shown, {
        width: width / view.zoom,
        height: height / view.zoom,
      });
      place ??= rowsFrom(middleOf(desk.engine.freePlace(size), size));
      const object = crypto.randomUUID();
      const box = place(size);
      if (at === null) desk.engine.camera.ensureVisible(box, roomForBar);
      await send(picture, { type: 'new', object, box });
    }
  }

  async function send(
    { blob, size }: PreparedPicture,
    target: WaitingPicture['target'],
  ): Promise<void> {
    const uploading = await begun.promise;
    await uploading.add({ media: crypto.randomUUID(), blob, size, target, addedAt: Date.now() });
  }

  function forFailed(act: (media: Id) => void): void {
    for (const { status, picture } of uploads.value) if (status === 'failed') act(picture.media);
  }

  watch(sessionState, () => {
    const session = desk?.session;
    if (session) queue?.settle((media) => session.isWaitingFor(media));
  });
  watch(
    () => sessionState.value?.connection.type,
    (connection) => {
      // Signed out or without access. Whoever comes back loads the pictures again.
      if (connection === 'ended') forgetMemory();
      if (connection !== 'live') return;
      queue?.resume();
      source.resume();
    },
  );

  return {
    uploads,
    preparing,
    mayAdd,
    load: (media) => source.load(media),
    changed: (ids) => {
      const view = desk?.session?.view;
      if (view !== undefined && [...ids].some((id) => view.get(id) === undefined)) source.tidy();
    },
    begin,
    add,
    bring: async (clip) => {
      const { signal } = new AbortController();
      const [{ bringPictures }, { uploadPicture, withPatience }] = await Promise.all([
        loadTools(),
        loadQueue(),
      ]);
      const { objects, missing } = await bringPictures(clip.objects, {
        load: (media) => requestFile(picturePath(clip.board, media), signal),
        store: (media, blob) =>
          withPatience(
            () => uploadPicture(board, media, blob, { signal, onProgress: () => undefined }),
            signal,
          ),
        newId: () => crypto.randomUUID(),
      });
      if (missing > 0) surroundings.missing(missing);
      return objects;
    },
    choose: () => {
      chooseFiles(true, (files) => void add(files, null));
    },
    replace: ({ id: object }) => {
      chooseFiles(false, ([file]) => {
        if (file === undefined) return;
        void prepared(file).then((picture) =>
          picture === null ? undefined : send(picture, { type: 'replace', object }),
        );
      });
    },
    retry: () => {
      forFailed((media) => queue?.retry(media));
    },
    sendAgain: async (picture) => {
      // Without a pause, because the refused change no longer protects the picture here.
      const uploading = queue ?? (await begun.promise);
      return uploading.sendAgain(picture);
    },
    discard: () => {
      forFailed((media) => queue?.discard(media));
    },
    close: () => {
      isClosed = true;
      queue?.stop();
      source.stop();
    },
  };
}

function middleOf({ x, y }: Point, { width, height }: Size): Point {
  return { x: x + width / 2, y: y + height / 2 };
}

import { can, type BoardObject, type Id, type ObjectOf, type Point } from '@zukumi/model';
import { computed, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import type { PictureDesk } from './picture-desk';
import type { Clip } from '../clipboard/board-clip';
import type { SessionState } from '../connection/session-contract';
import { untilLoaded, type AskAgain } from '../loading/retry';
import type { AddingPorts } from './add-pictures';
import { boardQueue, type BoardQueue } from './board-queue';
import { chooseFiles } from './choose-files';
import { PictureSource } from './picture-source';
import { forgetMemory } from '../session/tab-memory';
import type { MissingPicture, PictureUpload } from './picture-uploads';
import type { PictureProblem, Size } from './prepare-picture';
import { UnstoredWork } from './unstored-work';

export interface PictureSurroundings {
  readonly board: Id;
  readonly person: Id;
  readonly canvasSize: Readonly<Ref<Size>>;
  readonly sessionState: Readonly<ShallowRef<Pick<SessionState, 'right' | 'connection'> | null>>;
  refused: (problem: PictureProblem) => void;
  /** Pictures that cannot be copied from another board. */
  missing: (count: number) => void;
  /** Pictures can no longer be kept for later. */
  storageFailed: () => void;
  /** The code for it could not be loaded. */
  readonly askAgain: AskAgain;
}

export interface Pictures {
  readonly uploads: Readonly<ShallowRef<readonly PictureUpload[]>>;
  /** Files that are still being made smaller. */
  readonly preparing: Readonly<ShallowRef<number>>;
  readonly mayAdd: ComputedRef<boolean>;
  /** Loads a picture of the board, also one that is still on its way. */
  load: (media: Id) => Promise<ImageBitmap>;
  /** Objects look different now or are gone. */
  changed: (ids: ReadonlySet<Id>) => void;
  /** Continues with what an earlier visit has left. */
  begin: (desk: PictureDesk) => Promise<void>;
  /** Adds pictures around a point, or on free space. */
  add: (files: readonly Blob[], at: Point | null) => Promise<void>;
  /** Objects of another board, with pictures that belong to this one. */
  bring: (clip: Clip) => Promise<readonly BoardObject[]>;
  choose: () => void;
  replace: (image: ObjectOf<'image'>) => void;
  retry: () => void;
  /** The server has a picture no longer. False if it is not here either. */
  sendAgain: (picture: MissingPicture) => Promise<boolean>;
  discard: () => void;
  /** The person does not want these on the board any more. */
  forget: (pictures: readonly Id[]) => void;
  close: () => void;
}

const importTools = () => import('./picture-tools');
const importQueue = () => import('./picture-queue');

/** Brings pictures onto a board: from files, the clipboard or another window. */
export function usePictures(surroundings: PictureSurroundings): Pictures {
  const { board, canvasSize, sessionState, askAgain, refused, missing } = surroundings;
  const loadTools = untilLoaded(importTools, askAgain);
  const loadQueue = untilLoaded(importQueue, askAgain);
  const mayAdd = computed(() => can(sessionState.value?.right ?? 'none', 'edit_objects'));
  const preparing = shallowRef(0);
  let desk: PictureDesk | null = null;
  const deskOf = (): PictureDesk | null => desk;
  const queue = boardQueue({ ...surroundings, mayAdd, loadQueue, deskOf });
  const { uploads, send } = queue;
  const source = new PictureSource(
    board,
    (media) => uploads.value.find(({ picture }) => picture.media === media)?.picture.blob,
    () => picturesShownOn(desk),
  );
  const adding = { canvasSize, preparing, deskOf, send, refused };
  const unstored = new UnstoredWork();
  const { add, choose, replace } = waysToAdd(adding, { mayAdd, loadTools, unstored });
  followSession(sessionState, { queue, source, deskOf });

  return {
    uploads,
    preparing,
    mayAdd,
    load: (media) => source.load(media),
    changed: (ids) => {
      if (isAnyGone(ids, desk)) source.tidy();
    },
    begin: (opened) => {
      desk = opened;
      return queue.begin();
    },
    add,
    bring: async (clip) => {
      const [{ bringPictures }, { bringClip }] = await Promise.all([loadTools(), loadQueue()]);
      return bringClip(clip, { board, bringPictures, missing });
    },
    choose,
    ...waysToSettle(queue),
    replace,
    close: () => {
      queue.close(unstored.settled());
      source.stop();
    },
  };
}

interface AddingTools {
  readonly mayAdd: ComputedRef<boolean>;
  readonly loadTools: () => ReturnType<typeof importTools>;
  readonly unstored: UnstoredWork;
}

/** Pictures from outside, onto the board or in place of another one. */
function waysToAdd(
  adding: Omit<AddingPorts, 'unnamedBy'>,
  { mayAdd, loadTools, unstored }: AddingTools,
): Pick<Pictures, 'add' | 'choose' | 'replace'> {
  const portsOfNow = (): AddingPorts => ({ ...adding, unnamedBy: adding.deskOf()?.unnamedBy });

  const add: Pictures['add'] = async (files, at) => {
    if (!mayAdd.value) return;
    const ports = portsOfNow();
    await unstored.hold(loadTools().then((tools) => tools.addPictures(files, at, ports)));
  };

  return {
    add,
    choose: () => {
      chooseFiles(true, (files) => void add(files, null));
    },
    replace: (image) => {
      chooseFiles(false, ([file]) => {
        if (file === undefined) return;
        const ports = portsOfNow();
        void unstored.hold(
          loadTools().then((tools) => tools.replacePicture(file, image.id, ports)),
        );
      });
    },
  };
}

function waysToSettle(
  queue: BoardQueue,
): Pick<Pictures, 'retry' | 'sendAgain' | 'discard' | 'forget'> {
  return {
    retry: () => {
      queue.forFailed((media) => queue.current()?.retry(media));
    },
    sendAgain: queue.sendAgain,
    discard: () => {
      queue.forFailed((media) => queue.current()?.discard(media));
    },
    forget: (pictures) => {
      for (const media of pictures) queue.current()?.discard(media);
    },
  };
}

function isAnyGone(ids: ReadonlySet<Id>, desk: PictureDesk | null): boolean {
  const view = desk?.session?.view;
  return view !== undefined && [...ids].some((id) => view.get(id) === undefined);
}

/** Everything the person may see right now, `null` before the board is there. */
function picturesShownOn(desk: PictureDesk | null): ReadonlySet<Id> | null {
  const view = desk?.session?.view;
  if (view === undefined) return null;
  const shown = new Set<Id>();
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object?.kind === 'image') shown.add(object.props.media);
  }
  return shown;
}

interface SessionFollowers {
  readonly queue: BoardQueue;
  readonly source: PictureSource;
  deskOf: () => PictureDesk | null;
}

/** Lets go of pictures the board has for good, and goes on once the connection is back. */
function followSession(
  sessionState: PictureSurroundings['sessionState'],
  { queue, source, deskOf }: SessionFollowers,
): void {
  watch(sessionState, () => {
    const session = deskOf()?.session ?? null;
    if (session !== null) queue.current()?.settle((media) => session.isWaitingFor(media));
  });
  watch(
    () => sessionState.value?.connection.type,
    (connection) => {
      // Signed out or without access. Whoever comes back loads the pictures again.
      if (connection === 'ended') {
        forgetMemory();
        queue.pause();
      }
      if (connection !== 'live') return;
      queue.resume();
      source.resume();
    },
  );
}

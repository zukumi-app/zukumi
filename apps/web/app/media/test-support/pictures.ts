import type { BoardObject, Id, ObjectOf, Operation } from '@zukumi/model';
import type { StoredImage } from '@zukumi/model/service';
import { expect, vi } from 'vitest';
import { effectScope, shallowRef, type EffectScope, type ShallowRef } from 'vue';
import { requestFile } from '../../api/request';
import type { Desk } from '../../board/desk';
import { FakeEngine } from '../../board/test-support';
import type { SessionState } from '../../connection/session-contract';
import type { ConnectionState } from '../../connection/live-connection';
import { newId } from '../../connection/test-support';
import { openBrowserPictures } from '../browser-pictures';
import { preparePicture } from '../prepare-picture';
import { uploadPicture } from '../upload';
import { usePictures, type Pictures, type PictureSurroundings } from '../use-pictures';
import { noPictureStorage } from '../waiting-picture';
import type { PictureDesk } from '../picture-desk';

export const file = new File(['x'], 'wall.jpg');

export const frame = { x: 0, y: 0, width: 400, height: 200 };

export const refused = vi.fn<PictureSurroundings['refused']>();

export const storageFailed = vi.fn<PictureSurroundings['storageFailed']>();

const missing = vi.fn<PictureSurroundings['missing']>();

export const perform = vi.fn<Desk['perform']>();

export const preview = vi.fn<Desk['preview']>();

export const isWaitingFor = vi.fn<(media: Id) => boolean>();

/** What a test can change about the page. */
interface Changing {
  /** Whether the browser can store what changes on the board. */
  canStore: boolean;
  /** The round that keeps the name from what is made now. */
  unnamedBy: Id | undefined;
}

export const now: Changing = {
  canStore: true,
  unnamedBy: undefined,
};

/** Stands for the window. */
let page: EventTarget;

/** Whether the browser would ask before it closes the page. */
export const wouldAsk = (): boolean =>
  !page.dispatchEvent(new Event('beforeunload', { cancelable: true }));

export let scope: EffectScope;

export let objects: Map<Id, BoardObject>;

export let engine: FakeEngine;

type Seen = Pick<SessionState, 'right' | 'connection'>;

export let session: ShallowRef<Seen | null>;

let desk: PictureDesk;

export function prepareBoard(): () => void {
  vi.resetAllMocks();
  now.canStore = true;
  now.unnamedBy = undefined;
  page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
  scope = effectScope();
  objects = new Map();
  engine = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  engine.freePlace.mockReturnValue({ x: 1000, y: 0 });
  session = shallowRef<Seen | null>(connected('edit'));
  desk = deskWith(engine.state);
  isWaitingFor.mockReturnValue(false);
  vi.mocked(openBrowserPictures).mockResolvedValue(noPictureStorage);
  vi.mocked(preparePicture).mockResolvedValue({
    blob: file,
    size: { width: 400, height: 200 },
    shown: { width: 400, height: 200 },
  });
  vi.mocked(uploadPicture).mockImplementation((_board, id) =>
    Promise.resolve<StoredImage>({ id, width: 400, height: 200 }),
  );
  return () => {
    scope.stop();
    vi.unstubAllGlobals();
  };
}

function deskWith(engineState: PictureDesk['engineState']): PictureDesk {
  const boardSession: PictureDesk['session'] = {
    view: { size: 0, get: (id) => objects.get(id), ids: () => objects.keys() },
    isWaitingFor,
    get stored(): Promise<boolean> {
      return Promise.resolve(now.canStore);
    },
  };
  return {
    ...{ engine, engineState, session: boardSession, perform, preview },
    get unnamedBy(): Id | undefined {
      return now.unnamedBy;
    },
  };
}

/** Somebody has selected something else. */
export function selectOther(): void {
  desk = deskWith({ ...engine.state, selection: ['other'] });
}

export function connected(
  right: 'edit' | 'view',
  connection: ConnectionState = { type: 'live' },
): Seen {
  return { right, connection };
}

export function asImage(object: BoardObject): ObjectOf<'image'> {
  if (object.kind !== 'image') throw new Error('The object is no picture');
  return object;
}

export function createdPicture(
  operation: Operation | undefined,
): { x?: number; width?: number } | null {
  return operation?.op === 'create' && operation.kind === 'image' ? operation.props : null;
}

export async function open(): Promise<Pictures> {
  const pictures = scope.run(() =>
    usePictures({
      board: newId(),
      person: newId(),
      canvasSize: shallowRef({ width: 1200, height: 800 }),
      sessionState: session,
      refused,
      storageFailed,
      missing,
      askAgain: () => Promise.resolve(),
    }),
  );
  if (pictures === undefined) throw new Error('The scope is closed');
  await pictures.begin(desk);
  return pictures;
}

export const done = (pictures: Pictures): Promise<void> =>
  vi.waitFor(() => {
    expect(pictures.uploads.value).toEqual([]);
  });

/** Looks at a picture of the board, and answers how to count the requests for it. */
export async function lookAt(pictures: Pictures, media: Id): Promise<() => number> {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn((blob: Blob) => Promise.resolve(blob)),
  );
  vi.mocked(requestFile).mockResolvedValue(file);
  await pictures.load(media);
  return () => vi.mocked(requestFile).mock.calls.length;
}

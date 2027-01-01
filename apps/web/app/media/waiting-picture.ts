import type { Id, ObjectOf, Rect } from '@zukumi/model';
import type { Size } from './prepare-picture';

export type PictureTarget = (
  | {
      readonly type: 'new';
      readonly object: Id;
      readonly box: Rect;
      /** What it looked like when the server refused it, for example cropped. */
      readonly props?: ObjectOf<'image'>['props'];
    }
  | { readonly type: 'replace'; readonly object: Id }
) & {
  /** The round it was made in, if that keeps the name. The picture may arrive long after its end. */
  readonly unnamedBy?: Id;
};

/** A picture on its way to the server. It appears for the others once the server has it. */
export interface WaitingPicture {
  readonly media: Id;
  readonly blob: Blob;
  /** In pixels. */
  readonly size: Size;
  /** The new object with its place, or the picture whose content is replaced. */
  readonly target: PictureTarget;
  readonly addedAt: number;
  /** Objects the server has refused because it had lost the picture. They come back with it. */
  readonly refused?: readonly PictureTarget[];
}

/** Keeps pictures until the server has them, also when the page is closed in between. */
export interface PictureStorage {
  /** Reports every picture that no other tab takes care of, now or later. */
  load: (found: (picture: WaitingPicture) => void) => Promise<void>;
  save: (picture: WaitingPicture) => Promise<void>;
  /** Changes nothing about a picture that is no longer kept. */
  remember: (media: Id, refused: readonly PictureTarget[]) => Promise<void>;
  /** Whether the picture is still in this browser, no matter which tab takes care of it. */
  has: (media: Id) => Promise<boolean>;
  remove: (media: Id) => Promise<void>;
  close: () => void;
}

/** For browsers without storage. A reload loses what has not been sent. */
export const noPictureStorage: PictureStorage = {
  load: () => Promise.resolve(),
  save: () => Promise.resolve(),
  remember: () => Promise.resolve(),
  has: () => Promise.resolve(false),
  remove: () => Promise.resolve(),
  close: () => undefined,
};

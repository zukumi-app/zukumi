import type { Id, ObjectOf, Rect } from '@zukumi/model';
import type { StoredImage } from '@zukumi/model/service';
import { failureCode, type FailureCode } from '../api/request';
import { attemptPause, isPassing } from './passing';
import type { PictureStorage, PictureTarget, WaitingPicture } from './waiting-picture';

export interface PictureUpload {
  readonly picture: WaitingPicture;
  /** `waiting` also covers a lost connection, then it goes on by itself. */
  readonly status: 'waiting' | 'uploading' | 'failed';
  /** From 0 to 1. */
  readonly progress: number;
  /** Why it failed and only goes on if the person wants it. */
  readonly problem: FailureCode | null;
}

export interface UploadPorts {
  readonly storage: PictureStorage;
  send: (
    picture: WaitingPicture,
    options: { onProgress: (share: number) => void; readonly signal: AbortSignal },
  ) => Promise<StoredImage>;
  /**
   * Puts the picture on the board, for every object the server has refused or else where it was meant to
   * go. `null` if the person may not do that any more.
   */
  place: (
    picture: WaitingPicture,
    stored: StoredImage,
    refused: readonly PictureTarget[],
  ) => PlacedPicture | null;
  changed: (uploads: readonly PictureUpload[]) => void;
  /** Pictures can no longer be kept for later. */
  storageFailed: () => void;
}

export interface PlacedPicture {
  /** Whether the browser has stored the changes of the board that show the picture. */
  readonly isKept: Promise<boolean>;
}

/** A picture the server no longer has, and the object that should show it. */
export interface MissingPicture {
  readonly media: Id;
  readonly object: Id;
  /** Where a new object was meant to be, `null` for one that is still there. */
  readonly box: Rect | null;
  /** What the new object looks like by now. */
  readonly props?: ObjectOf<'image'>['props'];
  /** The round its change was made in, if that keeps the name. */
  readonly unnamedBy?: Id;
}

/** Brings pictures to the server, one after the other, and puts each on the board once it is there. */
export class PictureUploads {
  #uploads: readonly PictureUpload[] = [];
  /** On the board, but not confirmed. Until then the server may forget them again. */
  readonly #placed = new Map<Id, WaitingPicture>();
  /** Media and object. */
  readonly #repeated = new Set<string>();
  /** Several objects may show the same picture. */
  readonly #refused = new Map<Id, readonly PictureTarget[]>();
  readonly #ports: UploadPorts;
  #current: { readonly media: Id; readonly abort: AbortController } | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #isStopped = false;
  #isPaused = false;

  constructor(ports: UploadPorts) {
    this.#ports = ports;
  }

  /** Continues with what an earlier visit has left. */
  start(): Promise<void> {
    return this.#store(
      this.#ports.storage.load(({ refused = [], ...picture }) => {
        const { media } = picture;
        const since = this.#refused.get(media) ?? [];
        if (refused.length > 0) this.#refused.set(media, [...refused, ...since]);
        if (since.length > 0) this.#remember(media);
        this.#enter(picture);
      }),
    );
  }

  async add(picture: WaitingPicture): Promise<void> {
    await this.#ports.storage.save(picture).catch(() => {
      if (!this.#isStopped) this.#ports.storageFailed();
    });
    this.#enter(picture);
  }

  /** The session is over. Nothing may be sent until the person is back. */
  pause(): void {
    this.#isPaused = true;
    clearTimeout(this.#timer);
    if (this.#current === null) return;
    this.#current.abort.abort();
    this.#change(this.#current.media, { status: 'waiting', progress: 0 });
  }

  /** The connection is back. */
  resume(): void {
    this.#isPaused = false;
    void this.#run();
  }

  retry(media: Id): void {
    this.#change(media, { status: 'waiting', problem: null });
    void this.#run();
  }

  /** Forgets what is on the board for good, or no longer wanted there. */
  settle(isWaiting: (media: Id) => boolean): void {
    for (const media of this.#placed.keys()) {
      if (isWaiting(media)) continue;
      this.#placed.delete(media);
      void this.#store(this.#ports.storage.remove(media));
    }
  }

  /** Sends a picture once more. False if it is no longer here or was refused twice. */
  async sendAgain({ media, box, props, ...change }: MissingPicture): Promise<boolean> {
    const { object } = change;
    const attempt = `${media}/${object}`;
    if (this.#repeated.has(attempt)) return false;
    this.#repeated.add(attempt);
    const target: PictureTarget =
      box === null
        ? { type: 'replace', ...change }
        : { type: 'new', box, ...change, ...(props !== undefined && { props }) };
    this.#refused.set(media, [...(this.#refused.get(media) ?? []), target]);
    // Another object needs it too, or an earlier visit has left it.
    if (this.#uploads.some(({ picture }) => picture.media === media)) {
      this.#remember(media);
      return true;
    }
    const picture = this.#placed.get(media);
    if (picture !== undefined) {
      this.#remember(media);
      this.#placed.delete(media);
      this.#enter({ ...picture, target });
      return true;
    }
    // It may still be loading, or another tab takes care of it.
    const isKept = await this.#ports.storage.has(media).catch(() => {
      if (!this.#isStopped) this.#ports.storageFailed();
      return false;
    });
    if (!isKept) this.#refused.delete(media);
    return isKept;
  }

  discard(media: Id): void {
    if (this.#current?.media === media) this.#current.abort.abort();
    this.#remove(media);
  }

  /** What has not arrived waits for the next visit. */
  stop(): void {
    this.#isStopped = true;
    clearTimeout(this.#timer);
    this.#current?.abort.abort();
    this.#ports.storage.close();
  }

  #enter(picture: WaitingPicture): void {
    if (this.#isStopped) return;
    this.#show([...this.#uploads, { picture, status: 'waiting', progress: 0, problem: null }]);
    void this.#run();
  }

  async #run(): Promise<void> {
    if (this.#current !== null || this.#isPaused || this.#hasStopped()) return;
    clearTimeout(this.#timer);
    const next = this.#uploads.find(({ status }) => status === 'waiting');
    if (next === undefined) return;
    const goesOn = await this.#send(next.picture);
    if (goesOn) await this.#run();
    else if (!this.#hasStopped()) this.#timer = setTimeout(() => void this.#run(), attemptPause);
  }

  #hasStopped(): boolean {
    return this.#isStopped;
  }

  /** False if the next picture would fail for the same reason. */
  async #send(picture: WaitingPicture): Promise<boolean> {
    const { media } = picture;
    const abort = new AbortController();
    this.#current = { media, abort };
    this.#change(media, { status: 'uploading', progress: 0 });
    try {
      const stored = await this.#ports.send(picture, {
        signal: abort.signal,
        onProgress: (progress) => {
          this.#change(media, { progress });
        },
      });
      if (abort.signal.aborted) return true;
      const placed = this.#ports.place(picture, stored, this.#refused.get(media) ?? []);
      if (placed === null) {
        this.#change(media, { status: 'failed', problem: 'forbidden' });
        return true;
      }
      if (this.#refused.delete(media)) void this.#forgetRefused(media, placed);
      this.#placed.set(media, picture);
      this.#hide(media);
      return true;
    } catch (error) {
      if (abort.signal.aborted) return true;
      const problem = failureCode(error);
      const waits = isPassing(problem);
      this.#change(media, waits ? { status: 'waiting' } : { status: 'failed', problem });
      return !waits;
    } finally {
      this.#current = null;
    }
  }

  /** Only once the waiting changes of the board are safe do they bring the objects back themselves. */
  async #forgetRefused(media: Id, { isKept }: PlacedPicture): Promise<void> {
    // Settled pictures are gone from the storage, and a closed one takes nothing any more.
    if ((await isKept) && !this.#isStopped) this.#remember(media);
  }

  /** The refused changes are gone, so the next visit knows only from here what the picture is for. */
  #remember(media: Id): void {
    void this.#store(this.#ports.storage.remember(media, this.#refused.get(media) ?? []));
  }

  #hide(media: Id): void {
    this.#show(this.#uploads.filter(({ picture }) => picture.media !== media));
  }

  #remove(media: Id): void {
    this.#refused.delete(media);
    this.#placed.delete(media);
    this.#hide(media);
    void this.#store(this.#ports.storage.remove(media));
  }

  #change(media: Id, change: Partial<PictureUpload>): void {
    this.#show(
      this.#uploads.map((upload) =>
        upload.picture.media === media ? { ...upload, ...change } : upload,
      ),
    );
  }

  #show(uploads: readonly PictureUpload[]): void {
    this.#uploads = uploads;
    if (!this.#isStopped) this.#ports.changed(uploads);
  }

  #store(work: Promise<void>): Promise<void> {
    return work.catch(() => {
      if (!this.#isStopped) this.#ports.storageFailed();
    });
  }
}

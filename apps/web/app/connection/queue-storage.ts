import type { Id, KeptText, QueuedTransaction } from '@zukumi/model';

export interface StoredText extends KeptText {
  readonly id: Id;
  /** It was to appear without a name. Not a cause, because older tabs would have no words for it. */
  readonly wasUnnamed?: true;
}

export interface QueueChange {
  readonly put?: readonly QueuedTransaction[];
  readonly remove?: readonly Id[];
  readonly keep?: readonly StoredText[];
  readonly forget?: readonly Id[];
}

/** What a browser remembers of a person on a board until the server has it. */
export interface QueueStorage {
  /** Waiting changes in the order they were made, including those of closed tabs. */
  load: () => Promise<{ queued: QueuedTransaction[]; texts: StoredText[] }>;
  /** Applies everything or nothing. Begins at once and takes effect in the order of the calls. */
  save: (change: QueueChange) => Promise<void>;
  close: () => void;
}

/** For browsers without storage. The session itself holds what waits, only a reload loses it. */
export const noStorage: QueueStorage = {
  load: () => Promise.resolve({ queued: [], texts: [] }),
  save: () => Promise.resolve(),
  close: () => undefined,
};

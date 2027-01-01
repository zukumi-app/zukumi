import type { Id, WaitingHiddenNote } from '@zukumi/model';
import type { RoundSettings } from '@zukumi/model/service';

/** The latest own version of a hidden note that nobody has confirmed or decided about. */
export interface StoredHiddenNote extends WaitingHiddenNote {
  readonly names: RoundSettings['names'];
  readonly createdAt: number;
  /** Id under which it comes to the board after the reveal, so that trying again adds it once. */
  readonly addedAs: Id | null;
}

export interface HiddenChange {
  readonly put?: readonly StoredHiddenNote[];
  readonly remove?: readonly Id[];
}

/** What a browser remembers of a person's hidden notes on a board until the server has them. */
export interface HiddenStorage {
  /** One draft of each note. */
  load: () => Promise<StoredHiddenNote[]>;
  /** What closed tabs have written in notes about whose first draft the server has decided. */
  left: () => Promise<StoredHiddenNote[]>;
  save: (change: HiddenChange) => Promise<void>;
  close: () => void;
}

/** For browsers without storage. */
export const noHiddenStorage: HiddenStorage = {
  load: () => Promise.resolve([]),
  left: () => Promise.resolve([]),
  save: () => Promise.resolve(),
  close: () => undefined,
};

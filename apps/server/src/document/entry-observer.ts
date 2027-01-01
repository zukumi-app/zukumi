import type { BoardState, Entry, Id, Seq } from '@zukumi/model';
import type { Database } from '../database/database.ts';

/** Called once the entries are saved and the board is free again. Nobody waits for what it starts. */
export type AfterSaving = () => void;

export interface SavedEntries {
  readonly board: Id;
  readonly entries: readonly Entry[];
  readonly before: BoardState;
  /** Who has made the change, by entry. Nobody for changes by the server. */
  readonly actors: ReadonlyMap<Seq, Id>;
  /** Made in a round without names, however late. Nothing that is kept may name who has made them. */
  readonly unnamed: ReadonlySet<Seq>;
}

/**
 * Told about saved entries inside the transaction that saves them, under the lock of the board. Others
 * wait meanwhile, so whatever takes longer belongs into the returned function.
 */
export interface EntryObserver {
  saved: (saved: SavedEntries, transaction: Database) => Promise<AfterSaving | null>;
}

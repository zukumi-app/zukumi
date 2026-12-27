import type { BoardState, Entry, Id, Seq } from '@zukumi/model';
import type { Database } from '../database/database.ts';

/** Called once the entries are saved and the board is free again. Nobody waits for what it starts. */
export type AfterSaving = () => void;

/**
 * Told about saved entries inside the transaction that saves them, under the lock of the board. Others
 * wait meanwhile, so whatever takes longer belongs into the returned function.
 */
export interface EntryObserver {
  saved(
    board: Id,
    entries: readonly Entry[],
    before: BoardState,
    transaction: Database,
    /** Who has made the change, by entry. Nobody for changes by the server. */
    actors: ReadonlyMap<Seq, Id>,
  ): Promise<AfterSaving | null>;
}

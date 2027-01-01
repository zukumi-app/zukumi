import type { Id, TransactionRule } from '@zukumi/model';
import type { Database } from '../database/database.ts';

/** What limits the changes of a board besides the rights. */
export interface BoardRules {
  /** Rules for the transactions of one person. */
  readonly rulesFor: (actor: Id) => readonly TransactionRule[];
  /** New notes keep nothing about who has written them. */
  readonly isUnnamed: boolean;
  /** Those of the named rounds that keep the names from notes made during them. */
  readonly unnamedRounds: ReadonlySet<Id>;
  /** Room for objects that nobody sees yet, but that will be on the board. */
  readonly reservedObjects: number;
}

/** What the transactions name that are about to be applied. */
export interface Named {
  readonly actors: readonly Id[];
  readonly rounds: readonly Id[];
}

export interface TransactionGuard {
  /**
   * Called under the lock of the board, so nothing it reads can change before the entry is saved. It
   * must not ask for the contents of the board, because reading them waits for this change.
   */
  load: (board: Id, named: Named, transaction: Database) => Promise<BoardRules>;
}

export async function loadRules(
  guards: readonly TransactionGuard[],
  board: Id,
  named: Named,
  transaction: Database,
): Promise<BoardRules> {
  const loaded: BoardRules[] = [];
  // One after the other, because a transaction has only one connection.
  for (const guard of guards) {
    try {
      loaded.push(await guard.load(board, named, transaction));
    } catch (cause) {
      // Otherwise a failure of the database would look like contents it does not take.
      throw new Error('The rules of the board could not be loaded', { cause });
    }
  }
  return {
    rulesFor: (actor) => loaded.flatMap((rules) => rules.rulesFor(actor)),
    isUnnamed: loaded.some(({ isUnnamed }) => isUnnamed),
    unnamedRounds: new Set(loaded.flatMap(({ unnamedRounds }) => [...unnamedRounds])),
    reservedObjects: loaded.reduce((sum, { reservedObjects }) => sum + reservedObjects, 0),
  };
}

import { Injectable } from '@nestjs/common';
import { can, type BoardAction, type Id, type Right } from '@zukumi/model';
import type { Expression, ExpressionBuilder, QueryCreator, RawBuilder, SqlBool } from 'kysely';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction, Tables } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { isAdmitting } from './admitting-links.ts';
import { candidatesOn, type Candidate } from './candidates.ts';
import { currentRightOf, noAccess, type CurrentRight } from './current-right.ts';
import { hasRight } from './may-read.ts';
import { withMoves, type PlannedMove } from './planned-moves.ts';
import { rightRows, type Shelf, type WantedRights } from './right-rows.ts';
import { Inject } from '../inject.ts';

/** A change of a board that is not in use, or that needs another lock before the one of the board. */
export interface AskedChange {
  readonly action: BoardAction;
  /** Whether the board is in use, as almost always, or in the trash. */
  readonly shelf?: Shelf;
  readonly lockFirst?: (transaction: Database) => Promise<void>;
}

const asChange = (asked: BoardAction | AskedChange): AskedChange =>
  typeof asked === 'string' ? { action: asked } : asked;

interface Asked {
  readonly board: Id;
  readonly account: Id;
  readonly action: BoardAction;
  readonly shelf: Shelf;
}

/** The only place that decides who may do what on a board. */
@Injectable()
export class BoardAccess {
  private readonly database: Database;
  private readonly bus: Bus;
  private readonly clock: Clock;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(Bus) bus: Bus,
    @Inject(CLOCK) clock: Clock,
  ) {
    this.database = database;
    this.bus = bus;
    this.clock = clock;
  }

  /**
   * Right of each account and guest. Inside the transaction of a change it cannot be withdrawn
   * meanwhile.
   */
  async rightsOf(
    board: Id,
    persons: readonly Id[],
    database: Database = this.database,
    shelf: Shelf = 'in_use',
  ): Promise<Map<Id, CurrentRight>> {
    const rights = await this.read(database, { boards: [board], persons, shelf });
    return new Map(persons.map((person) => [person, rights.get(keyOf(board, person)) ?? noAccess]));
  }

  /** Right of one person on each board of a list. */
  async rightsOn(
    boards: readonly Id[],
    person: Id,
    database: Database = this.database,
  ): Promise<Map<Id, CurrentRight>> {
    const rights = await this.read(database, { boards, persons: [person], shelf: 'in_use' });
    return new Map(boards.map((board) => [board, rights.get(keyOf(board, person)) ?? noAccess]));
  }

  /** What one person may still do on each board of a team after leaving it. Only bans outlast that. */
  async rightsAfterLeaving(boards: readonly Id[], person: Id): Promise<Map<Id, Right>> {
    const wanted = { boards, persons: [person], shelf: 'in_use' } as const;
    const rows = await rightRows(this.database, wanted, this.clock.now());
    const onlyBan = (entry: Right | null): Right | null => (entry === 'none' ? entry : null);
    return new Map(
      rows.map((row) => {
        const [entry, projectEntry] = [onlyBan(row.entry), onlyBan(row.projectEntry)];
        const { right } = currentRightOf({ ...row, teamRole: null, entry, projectEntry });
        return [row.board, right];
      }),
    );
  }

  /** Tells the right of each of these pairs, all read at once. */
  async rightsOfPairs(
    pairs: readonly Candidate[],
  ): Promise<(board: Id, person: Id) => CurrentRight> {
    const boards = [...new Set(pairs.map(({ board }) => board))];
    const persons = [...new Set(pairs.map(({ person }) => person))];
    const rights = await this.read(this.database, {
      boards,
      persons,
      shelf: 'in_use',
      only: pairs,
    });
    return (board, person) => rights.get(keyOf(board, person)) ?? noAccess;
  }

  /** The right of everybody who may open the board, for each of a list. With moves, after them. */
  async readersOf(
    boards: readonly Id[],
    moves: readonly PlannedMove[] = [],
  ): Promise<Map<Id, Map<Id, Right>>> {
    const readers = new Map<Id, Map<Id, Right>>(boards.map((board) => [board, new Map()]));
    if (boards.length === 0) return readers;
    const source = moves.length === 0 ? this.database : withMoves(this.database, moves);
    const candidates = await candidatesOn(source, boards);
    const persons = [...new Set(candidates.map(({ person }) => person))];
    const rights = await this.read(source, {
      boards,
      persons,
      shelf: 'in_use',
      only: candidates,
    });
    for (const { board, person } of candidates) {
      const right = rights.get(keyOf(board, person))?.right ?? 'none';
      if (right !== 'none') readers.get(board)?.set(person, right);
    }
    return readers;
  }

  private async read(
    database: QueryCreator<Tables>,
    wanted: WantedRights,
  ): Promise<Map<string, CurrentRight>> {
    const rows = await rightRows(database, wanted, this.clock.now());
    return new Map(rows.map((row) => [keyOf(row.board, row.id), currentRightOf(row)]));
  }

  async rightOf(
    board: Id,
    person: Id,
    database: Database = this.database,
    shelf: Shelf = 'in_use',
  ): Promise<CurrentRight> {
    const rights = await this.read(database, { boards: [board], persons: [person], shelf });
    return rights.get(keyOf(board, person)) ?? noAccess;
  }

  async rightFor(board: Id, person: Id, database?: Database): Promise<Right> {
    return (await this.rightOf(board, person, database)).right;
  }

  /** Without the right to view, the board does not exist for this account. */
  async require(
    board: Id,
    account: Id,
    action: BoardAction,
    database: Database = this.database,
  ): Promise<Right> {
    return (await this.allowed({ board, account, action, shelf: 'in_use' }, database)).right;
  }

  /**
   * For everything that outlasts the right, such as a copy, and for taking part in a workshop. After
   * giving a reason, the administration may only look at a board and correct it.
   */
  async requireLasting(
    board: Id,
    account: Id,
    action: BoardAction,
    database: Database = this.database,
  ): Promise<Right> {
    const asked = { board, account, action, shelf: 'in_use' } as const;
    const { isVisit, right } = await this.allowed(asked, database);
    if (isVisit) throw new ProblemException('forbidden');
    return right;
  }

  /**
   * For what is only kept about the person, such as a visit. Whether the administration is here for a
   * short time only, so that nothing of it may stay.
   */
  async isVisiting(board: Id, account: Id, database: Database): Promise<boolean> {
    const asked = { board, account, action: 'view', shelf: 'in_use' } as const;
    return (await this.allowed(asked, database)).isVisit;
  }

  private async allowed(
    { board, account, action, shelf }: Asked,
    database: Database,
  ): Promise<CurrentRight> {
    const current = await this.rightOf(board, account, database, shelf);
    if (current.needsReason) throw new ProblemException('reason_needed');
    if (!can(current.right, 'view')) throw new ProblemException('not_found');
    if (!can(current.right, action)) throw new ProblemException('forbidden');
    return current;
  }

  /**
   * The way for every answer about a board: check, build, check. What it contains may be newer than the
   * first check. With another right than before it is built once more. The check in front only keeps
   * others from having a board read that they may not see.
   */
  async answer<T>(
    board: Id,
    account: Id,
    action: BoardAction,
    build: (current: CurrentRight) => Promise<T>,
  ): Promise<T> {
    const asked = { board, account, action, shelf: 'in_use' } as const;
    let current = await this.allowed(asked, this.database);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const answer = await build(current);
      const { right } = current;
      current = await this.allowed(asked, this.database);
      if (current.right === right) return answer;
    }
    throw new ProblemException('unavailable');
  }

  /**
   * The way for every change of a board or its access: lock, check, write. A right that was checked
   * before the lock may be gone by then. The check in front only keeps others from waiting for people
   * who may not do it anyway. Whatever else has to be locked before a board comes first.
   */
  async change<T>(
    board: Id,
    account: Id,
    asked: BoardAction | AskedChange,
    write: (transaction: DatabaseTransaction, right: Right) => Promise<T>,
  ): Promise<T> {
    const { action, shelf = 'in_use', lockFirst } = asChange(asked);
    const needed = { board, account, action, shelf };
    await this.allowed(needed, this.database);
    return this.database.transaction().execute(async (transaction) => {
      await lockFirst?.(transaction);
      await lockBoard(transaction, board);
      const { right } = await this.allowed(needed, transaction);
      return write(transaction, right);
    });
  }

  /** Condition for lists: boards the account may at least view. It can come from a column as well. */
  isReadable(
    builder: ExpressionBuilder<Tables, 'board'>,
    account: Id | RawBuilder<Id>,
  ): Expression<SqlBool> {
    const hasLink = builder(
      'board.id',
      'in',
      builder
        .selectFrom('share_link')
        .select('share_link.board_id')
        .where((link) =>
          isAdmitting(
            link,
            typeof account === 'string' ? link.val(account) : account,
            this.clock.now(),
          ),
        ),
    );
    return builder.and([
      builder('board.trashed_at', 'is', null),
      hasRight(account, 'view', hasLink, this.clock.now()),
    ]);
  }

  /** Condition for the trash: boards the account may bring back. */
  isRestorable(builder: ExpressionBuilder<Tables, 'board'>, account: Id): Expression<SqlBool> {
    return builder.and([
      builder('board.trashed_at', 'is not', null),
      hasRight(account, 'full', builder.val(false), this.clock.now()),
    ]);
  }

  /** For changes that give or take rights. Everybody who has the board open notices them. */
  async changeAccess<T>(
    board: Id,
    actor: Id,
    asked: BoardAction | AskedChange,
    write: (transaction: DatabaseTransaction, right: Right) => Promise<T>,
  ): Promise<T> {
    const result = await this.change(board, actor, asked, async (transaction, right) => {
      const written = await write(transaction, right);
      await countUp(transaction, board);
      return written;
    });
    this.bus.tellBoard(board, { type: 'access' });
    return result;
  }

  /** For people who get access by themselves. Whoever calls it has to check that they may. */
  async admit(board: Id, write: (transaction: Database) => Promise<void>): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      await lockBoard(transaction, board);
      await write(transaction);
      await countUp(transaction, board);
    });
    this.bus.tellBoard(board, { type: 'access' });
  }
}

function keyOf(board: Id, person: Id): string {
  return `${board} ${person}`;
}

/** Nobody can change the board or the rights at it any more until the transaction ends. */
export async function lockBoard(transaction: Database, board: Id): Promise<void> {
  await transaction
    .selectFrom('board')
    .select('id')
    .where('id', '=', board)
    .forNoKeyUpdate()
    .execute();
}

async function countUp(transaction: Database, board: Id): Promise<void> {
  await transaction
    .updateTable('board')
    .set((builder) => ({ access_version: builder('access_version', '+', 1) }))
    .where('id', '=', board)
    .execute();
}

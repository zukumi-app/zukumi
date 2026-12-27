import { Inject, Injectable } from '@nestjs/common';
import {
  accessOf,
  can,
  effectiveRight,
  type AccessInput,
  type AccessSource,
  type BoardAction,
  type Id,
  type LinkRight,
  type PersonRole,
  type Right,
  type TeamRole,
} from '@zukumi/model';
import {
  sql,
  type Expression,
  type ExpressionBuilder,
  type RawBuilder,
  type SqlBool,
} from 'kysely';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction, Tables } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { earliest } from './earliest.ts';
import { linkRank, linkRight } from './link-right.ts';
import { hasRight } from './may-read.ts';

export interface CurrentRight {
  /** What the person may do with the contents right now. */
  readonly right: Right;
  /** The same without links, an open workshop and a reason, which end by themselves. */
  readonly lasting: Right;
  /** The lasting right if there were no entry at the board. */
  readonly withoutEntry: Right;
  /** Why the person has a right. */
  readonly source: AccessSource;
  /** The administration may edit after giving a reason. Until then the right is `none`. */
  readonly needsReason: boolean;
  /** The administration only has the right for a short time, because it has given a reason. */
  readonly isVisit: boolean;
  /** When the right changes by itself, because what it comes from ends. */
  readonly until: Date | null;
  /** The link the right comes from. `null` if the person has it anyway. */
  readonly link: Id | null;
}

export const noAccess: CurrentRight = {
  right: 'none',
  lasting: 'none',
  withoutEntry: 'none',
  source: 'none',
  needsReason: false,
  isVisit: false,
  until: null,
  link: null,
};

/** In the trash, a board gives nobody any right but that to bring it back or to delete it. */
type Shelf = 'in_use' | 'in_trash';

/** The only place that decides who may do what on a board. */
@Injectable()
export class BoardAccess {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(Bus) private readonly bus: Bus,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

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
    const rights = await this.read([board], persons, database, shelf);
    return new Map(persons.map((person) => [person, rights.get(keyOf(board, person)) ?? noAccess]));
  }

  /** Right of one person on each board of a list. */
  async rightsOn(boards: readonly Id[], person: Id): Promise<Map<Id, CurrentRight>> {
    const rights = await this.read(boards, [person], this.database, 'in_use');
    return new Map(boards.map((board) => [board, rights.get(keyOf(board, person)) ?? noAccess]));
  }

  private async read(
    boards: readonly Id[],
    persons: readonly Id[],
    database: Database,
    shelf: Shelf,
  ): Promise<Map<string, CurrentRight>> {
    const rights = new Map<string, CurrentRight>();
    if (boards.length === 0 || persons.length === 0) return rights;
    const now = this.clock.now();
    const rows = await database
      .with('person', (query) =>
        query
          .selectFrom('account')
          .select(['id', sql<PersonRole>`role`.as('role')])
          .where('id', 'in', persons)
          .where('blocked_at', 'is', null)
          .unionAll(
            query
              .selectFrom('guest')
              .select(['id', sql<PersonRole>`'link_guest'`.as('role')])
              .where('id', 'in', persons),
          ),
      )
      .selectFrom('board')
      .innerJoin('organization', 'organization.id', 'board.organization_id')
      .innerJoin('person', (join) => join.onTrue())
      .leftJoin('board_access as entry', (join) =>
        join.onRef('entry.board_id', '=', 'board.id').onRef('entry.account_id', '=', 'person.id'),
      )
      .leftJoin('project_access as project_entry', (join) =>
        join
          .onRef('project_entry.project_id', '=', 'board.project_id')
          .onRef('project_entry.account_id', '=', 'person.id'),
      )
      .leftJoin('team_member as member', (join) =>
        join
          .onRef('member.team_id', '=', 'board.team_id')
          .onRef('member.account_id', '=', 'person.id'),
      )
      .leftJoin('admin_visit as reason', (join) =>
        join
          .onRef('reason.board_id', '=', 'board.id')
          .onRef('reason.account_id', '=', 'person.id')
          .on('reason.until', '>', now),
      )
      .leftJoinLateral(
        (query) =>
          query
            .selectFrom('share_link')
            .select([
              'share_link.id',
              linkRight('share_link.access_right', 'organization.highest_link_right').as('right'),
              'share_link.expires_at',
            ])
            .whereRef('share_link.board_id', '=', 'board.id')
            .where((builder) => this.isAdmitting(builder, builder.ref('person.id')))
            .orderBy(linkRank('share_link.access_right', 'organization.highest_link_right'))
            .orderBy('share_link.expires_at', 'desc')
            .limit(1)
            .as('link'),
        (join) => join.onTrue(),
      )
      .leftJoin('workshop', (join) =>
        join.onRef('workshop.board_id', '=', 'board.id').on('workshop.open_until', '>', now),
      )
      .select([
        'board.id as board',
        'person.id',
        'person.role',
        'board.owner_id as owner',
        'board.member_default as memberDefault',
        'member.role as teamRole',
        'entry.access_right as entry',
        'project_entry.access_right as projectEntry',
        'reason.until as reasonEndsAt',
        'link.id as linkId',
        'link.right as linkRight',
        'link.expires_at as linkEndsAt',
        'workshop.open_until as openUntil',
      ])
      .where('board.id', 'in', boards)
      .where('board.trashed_at', shelf === 'in_use' ? 'is' : 'is not', null)
      .execute();
    for (const row of rows) rights.set(keyOf(row.board, row.id), currentRightOf(row));
    return rights;
  }

  async rightOf(
    board: Id,
    person: Id,
    database: Database = this.database,
    shelf: Shelf = 'in_use',
  ): Promise<CurrentRight> {
    const rights = await this.read([board], [person], database, shelf);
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
    shelf: Shelf = 'in_use',
  ): Promise<Right> {
    const { right } = await this.allowed(board, account, action, database, shelf);
    return right;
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
    const { isVisit, right } = await this.allowed(board, account, action, database, 'in_use');
    if (isVisit) throw new ProblemException('forbidden');
    return right;
  }

  /**
   * For what is only kept about the person, such as a visit. Whether the administration is here for a
   * short time only, so that nothing of it may stay.
   */
  async isVisiting(board: Id, account: Id, database: Database): Promise<boolean> {
    return (await this.allowed(board, account, 'view', database, 'in_use')).isVisit;
  }

  private async allowed(
    board: Id,
    account: Id,
    action: BoardAction,
    database: Database,
    shelf: Shelf,
  ): Promise<CurrentRight> {
    const current = await this.rightOf(board, account, database, shelf);
    if (current.needsReason) throw new ProblemException('reason_needed');
    if (!can(current.right, 'view')) throw new ProblemException('not_found');
    if (!can(current.right, action)) throw new ProblemException('forbidden');
    return current;
  }

  /**
   * The way for every change of a board or its access: lock, check, write. A right that was checked
   * before the lock may be gone by then. The check in front only keeps others from waiting for people
   * who may not do it anyway. Whatever else has to be locked before a board comes first.
   */
  async change<T>(
    board: Id,
    account: Id,
    action: BoardAction,
    write: (transaction: DatabaseTransaction, right: Right) => Promise<T>,
    shelf: Shelf = 'in_use',
    lockFirst?: (transaction: Database) => Promise<void>,
  ): Promise<T> {
    await this.require(board, account, action, this.database, shelf);
    return this.database.transaction().execute(async (transaction) => {
      await lockFirst?.(transaction);
      await lockBoard(transaction, board);
      return write(transaction, await this.require(board, account, action, transaction, shelf));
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
          this.isAdmitting(link, typeof account === 'string' ? link.val(account) : account),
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
    action: BoardAction,
    write: (transaction: DatabaseTransaction, right: Right) => Promise<T>,
    shelf: Shelf = 'in_use',
    lockFirst?: (transaction: Database) => Promise<void>,
  ): Promise<T> {
    const writeAndCount = async (transaction: DatabaseTransaction, right: Right): Promise<T> => {
      const written = await write(transaction, right);
      await countUp(transaction, board);
      return written;
    };
    const result = await this.change(board, actor, action, writeAndCount, shelf, lockFirst);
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

  /** For tidying up after somebody. Asks for no right, so nothing on the board itself may change. */
  async tidy(board: Id, work: (transaction: Database) => Promise<void>): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      await lockBoard(transaction, board);
      await work(transaction);
    });
  }

  /** Condition for links that give the person access right now. */
  private isAdmitting(
    builder: ExpressionBuilder<Tables, 'share_link'>,
    person: Expression<Id>,
  ): Expression<SqlBool> {
    return builder.and([
      builder('share_link.revoked_at', 'is', null),
      builder('share_link.expires_at', '>', this.clock.now()),
      builder.or([
        builder(
          'share_link.id',
          'in',
          builder
            .selectFrom('share_link_use')
            .select('share_link_use.link_id')
            .where('share_link_use.account_id', '=', person),
        ),
        builder(
          'share_link.id',
          'in',
          builder
            .selectFrom('guest')
            .innerJoin('share_link as own', 'own.id', 'guest.link_id')
            .innerJoin('board as place', 'place.id', 'own.board_id')
            .innerJoin('organization', 'organization.id', 'place.organization_id')
            .select('guest.link_id')
            .where('guest.id', '=', person)
            .where('guest.removed_at', 'is', null)
            .where('organization.allows_guests', '=', true),
        ),
      ]),
    ]);
  }
}

function keyOf(board: Id, person: Id): string {
  return `${board} ${person}`;
}

interface RightRow {
  readonly id: Id;
  readonly role: PersonRole;
  readonly owner: Id | null;
  readonly memberDefault: Right | null;
  readonly teamRole: TeamRole | null;
  readonly entry: Right | null;
  readonly projectEntry: Right | null;
  readonly reasonEndsAt: Date | null;
  readonly linkId: Id | null;
  readonly linkRight: LinkRight | null;
  readonly linkEndsAt: Date | null;
  readonly openUntil: Date | null;
}

function currentRightOf(row: RightRow): CurrentRight {
  const { id, role, entry, projectEntry, linkRight, openUntil, reasonEndsAt } = row;
  const input: AccessInput = {
    account: { id, role },
    place: placeOf(row),
    entry,
    projectEntry,
    link: linkRight,
    isWorkshopOpen: openUntil !== null,
    hasReason: reasonEndsAt !== null,
  };
  const { right, source, needsReason } = accessOf(input);
  const lasting = { ...input, link: null, isWorkshopOpen: false, hasReason: false };
  const needsLink = right !== effectiveRight({ ...input, link: null });
  const isVisit = !needsReason && accessOf({ ...input, hasReason: false }).needsReason;
  return {
    right,
    lasting: effectiveRight(lasting),
    withoutEntry: effectiveRight({ ...lasting, entry: null }),
    source,
    needsReason,
    isVisit,
    // Link and workshop may give the same right, so the one that ends first may change nothing.
    until: earliest([row.linkEndsAt, openUntil, isVisit ? reasonEndsAt : null]),
    link: needsLink ? row.linkId : null,
  };
}

/** The database makes sure that a board has either an owner or a team with a default. */
function placeOf({ owner, memberDefault, teamRole }: RightRow): AccessInput['place'] {
  return owner === null
    ? { type: 'team', role: teamRole, memberDefault: memberDefault ?? 'none' }
    : { type: 'personal', owner };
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

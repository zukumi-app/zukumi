import { Inject, Injectable } from '@nestjs/common';
import type { AccessList, AccessReason, AuditAction, Id, Right } from '@zukumi/model';
import { sql } from 'kysely';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { inNameOrder } from '../database/name-order.ts';
import { recordEvent } from '../events/record-event.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef } from '../identity/people.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { isAllowed, requireAllowedDomain } from './allowed-domains.ts';
import { BoardAccess, noAccess } from './board-access.ts';

/** How long the administration may see a board after giving a reason. */
const visitMs = 60 * 60 * 1000;

/** Who has access to a board and why, and how that changes. */
@Injectable()
export class AccessEntries {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BoardAccess) private readonly access: BoardAccess,
    @Inject(AuditLog) private readonly audit: AuditLog,
  ) {}

  /** Members with nothing but the default of the team only count, because there can be hundreds. */
  async list(board: Id): Promise<AccessList> {
    const { memberDefault, team } = await this.database
      .selectFrom('board')
      .select(['member_default as memberDefault', 'team_id as team'])
      .where('id', '=', board)
      .executeTakeFirstOrThrow();
    const people = await this.peopleAt(board);
    const ids = people.map(({ id }) => id);
    const rights = await this.access.rightsOf(board, ids);
    const members =
      team === null
        ? []
        : await this.database
            .selectFrom('team_member')
            .select('account_id as account')
            .where('team_id', '=', team)
            .where('role', '=', 'member')
            .execute();
    return {
      memberDefault,
      memberCount: members.filter(({ account }) => !ids.includes(account)).length,
      entries: people.map(({ entry, canReturn, ...account }) => {
        const { right, source, withoutEntry } = rights.get(account.id) ?? noAccess;
        return {
          person: accountRef(account),
          right,
          source,
          entry,
          canReturn,
          staysWithoutEntry: withoutEntry !== 'none',
        };
      }),
    };
  }

  /** `null` removes the entry. */
  async set(board: Id, actor: Id, account: Id, right: Right | null): Promise<void> {
    await this.access.changeAccess(board, actor, 'manage_access', (transaction) =>
      this.write(transaction, board, actor, account, right),
    );
  }

  /** For changes that are part of something else. Needs `changeAccess` around it. */
  async write(
    transaction: DatabaseTransaction,
    board: Id,
    actor: Id,
    account: Id,
    right: Right | null,
  ): Promise<void> {
    const before = await transaction
      .selectFrom('board_access')
      .select('access_right as right')
      .where('board_id', '=', board)
      .where('account_id', '=', account)
      .executeTakeFirst();
    if (right === null) {
      if (before === undefined) throw new ProblemException('not_found');
      if (before.right === 'none') await requireAllowedDomain(transaction, account);
      await transaction
        .deleteFrom('board_access')
        .where('board_id', '=', board)
        .where('account_id', '=', account)
        .execute();
    } else {
      await requireEntryWithEffect(transaction, board, account);
      if (right !== 'none' && !(await this.hasAccess(transaction, board, account))) {
        await requireAllowedDomain(transaction, account);
      }
      await transaction
        .insertInto('board_access')
        .values({ board_id: board, account_id: account, access_right: right })
        .onConflict((conflict) =>
          conflict.columns(['board_id', 'account_id']).doUpdateSet({ access_right: right }),
        )
        .execute();
    }
    await this.record(transaction, 'board.access_changed', board, actor, {
      before: { person: account, value: before?.right ?? null },
      after: { person: account, value: right },
    });
    if (right === (before?.right ?? null)) return;
    const origin = { by: actor, at: this.clock.now(), subject: account };
    await recordEvent(transaction, board, { kind: 'access_changed', right }, origin);
  }

  /** Without counting what ends by itself. */
  private async hasAccess(database: Database, board: Id, account: Id): Promise<boolean> {
    return (await this.access.rightOf(board, account, database)).lasting !== 'none';
  }

  /** What every member of the team may do without an entry. */
  async setMemberDefault(board: Id, actor: Id, right: Right): Promise<void> {
    await this.access.changeAccess(board, actor, 'manage_access', async (transaction) => {
      const { before } = await transaction
        .selectFrom('board')
        .select('member_default as before')
        .where('id', '=', board)
        .executeTakeFirstOrThrow();
      if (before === null) throw new ProblemException('invalid_request');
      await transaction
        .updateTable('board')
        .set({ member_default: right })
        .where('id', '=', board)
        .execute();
      await this.record(transaction, 'board.default_changed', board, actor, {
        before,
        after: right,
      });
      if (right === before) return;
      const origin = { by: actor, at: this.clock.now() };
      await recordEvent(transaction, board, { kind: 'team_access_changed', right }, origin);
    });
  }

  /** Opens the board for the administration for an hour. */
  async giveReason(board: Id, actor: Id, reason: AccessReason): Promise<void> {
    const { needsReason, right } = await this.access.rightOf(board, actor);
    if (!needsReason) {
      throw new ProblemException(right === 'none' ? 'not_found' : 'invalid_request');
    }
    const until = new Date(this.clock.now().getTime() + visitMs);
    await this.database.transaction().execute(async (transaction) => {
      await transaction
        .insertInto('admin_visit')
        .values({ board_id: board, account_id: actor, reason, until })
        .onConflict((conflict) =>
          conflict.columns(['board_id', 'account_id']).doUpdateSet({ reason, until }),
        )
        .execute();
      await this.record(transaction, 'board.opened_with_reason', board, actor, { after: reason });
    });
  }

  /** The owner, everybody with a role that counts and everybody with an entry. */
  private peopleAt(board: Id) {
    return this.database
      .selectFrom('board')
      .innerJoin('organization', 'organization.id', 'board.organization_id')
      .innerJoin('account', (join) => join.onTrue())
      .leftJoin('board_access as entry', (join) =>
        join.onRef('entry.board_id', '=', 'board.id').onRef('entry.account_id', '=', 'account.id'),
      )
      .leftJoin('project_access as project_entry', (join) =>
        join
          .onRef('project_entry.project_id', '=', 'board.project_id')
          .onRef('project_entry.account_id', '=', 'account.id'),
      )
      .leftJoin('team_member as member', (join) =>
        join
          .onRef('member.team_id', '=', 'board.team_id')
          .onRef('member.account_id', '=', 'account.id'),
      )
      .select([
        'account.id',
        'account.display_name as name',
        'account.color',
        'entry.access_right as entry',
        isAllowed(sql.ref('account.email')).as('canReturn'),
      ])
      .where('board.id', '=', board)
      .where((where) =>
        where.or([
          where('account.id', '=', where.ref('board.owner_id')),
          where('member.role', 'in', ['owner', 'admin']),
          where('entry.access_right', 'is not', null),
          where('project_entry.access_right', 'is not', null),
        ]),
      )
      .orderBy(inNameOrder('account.display_name'))
      .orderBy('account.id')
      .execute();
  }

  private async record(
    transaction: DatabaseTransaction,
    action: AuditAction,
    board: Id,
    actor: Id,
    values: Pick<Parameters<AuditLog['record']>[1], 'before' | 'after'>,
  ): Promise<void> {
    const target = { type: 'board', id: board } as const;
    await this.audit.record(transaction, { actor, action, target, ...values });
  }
}

/** Owners and administrators have full access anyway, so an entry would only pretend something. */
async function requireEntryWithEffect(
  transaction: Database,
  board: Id,
  account: Id,
): Promise<void> {
  const found = await transaction
    .selectFrom('board')
    .innerJoin('account', (join) =>
      join
        .onRef('account.organization_id', '=', 'board.organization_id')
        .on('account.id', '=', account),
    )
    .leftJoin('team_member as member', (join) =>
      join
        .onRef('member.team_id', '=', 'board.team_id')
        .onRef('member.account_id', '=', 'account.id'),
    )
    .select([
      'account.role',
      'member.role as teamRole',
      'board.owner_id as owner',
      'board.team_id as team',
    ])
    .where('board.id', '=', board)
    .executeTakeFirst();
  if (found === undefined) throw new ProblemException('not_found');
  const { role, teamRole, owner, team } = found;
  const rolesThatCount = team === null ? [] : [role, teamRole];
  if (owner === account || rolesThatCount.some((each) => each === 'owner' || each === 'admin')) {
    throw new ProblemException('invalid_request');
  }
}

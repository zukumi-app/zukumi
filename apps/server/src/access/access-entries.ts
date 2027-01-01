import { Injectable } from '@nestjs/common';
import type { Id, Right } from '@zukumi/model';
import type {
  AccessList,
  AccessReason,
  AuditAction,
  EntrySeen,
  MemberDefaultSeen,
} from '@zukumi/model/service';
import { sql, type RawBuilder } from 'kysely';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { inNameOrder } from '../database/name-order.ts';
import { recordEvent } from '../events/record-event.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef, shownPicture } from '../identity/people.ts';
import { withdrawMails } from '../mail/mail-queue.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { isAllowed, requireAllowedDomain } from './allowed-domains.ts';
import { BoardAccess } from './board-access.ts';
import { noAccess } from './current-right.ts';
import { requireSeenEntry } from './seen-entry.ts';
import { Inject } from '../inject.ts';

/** How long the administration may see a board after giving a reason. */
const visitMs = 60 * 60 * 1000;

interface EntryChange {
  readonly board: Id;
  readonly actor: Id;
  readonly account: Id;
  /** `null` removes the entry. */
  readonly right: Right | null;
  readonly seen?: EntrySeen;
}

interface RecordedChange extends Pick<Parameters<AuditLog['record']>[1], 'before' | 'after'> {
  readonly action: AuditAction;
  readonly board: Id;
  readonly actor: Id;
}

/** Who has access to a board and why, and how that changes. */
@Injectable()
export class AccessEntries {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly audit: AuditLog;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(AuditLog) audit: AuditLog,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.audit = audit;
  }

  /** Members with nothing but the default of the team only count, because there can be hundreds. */
  async list(board: Id): Promise<AccessList> {
    const { memberDefault, team } = await this.database
      .selectFrom('board')
      .select(['member_default as memberDefault', 'team_id as team'])
      .where('id', '=', board)
      .executeTakeFirstOrThrow();
    const found = await this.peopleAt(board);
    const rights = await this.access.rightsOf(
      board,
      found.map(({ id }) => id),
    );
    // Whoever has used a link need not have the right from it, or any at all.
    const people = found.filter(({ id, isNamed }) => isNamed || rights.get(id)?.source === 'link');
    const ids = people.map(({ id }) => id);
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
        const { right, source, withoutEntry, byLink } = rights.get(account.id) ?? noAccess;
        return {
          person: accountRef(account),
          right,
          source,
          entry,
          canReturn,
          staysWithoutEntry: withoutEntry !== 'none',
          linkRight: byLink,
        };
      }),
    };
  }

  /** Refused if the account has another entry by now than the person saw. */
  async set(change: EntryChange): Promise<void> {
    const { board, actor } = change;
    await this.access.changeAccess(board, actor, 'manage_access', (transaction) =>
      this.write(transaction, change),
    );
  }

  /** For changes that are part of something else. Needs `changeAccess` around it. */
  async write(
    transaction: DatabaseTransaction,
    { board, actor, account, right, seen = {} }: EntryChange,
  ): Promise<void> {
    const entry = await transaction
      .selectFrom('board_access')
      .select('access_right as right')
      .where('board_id', '=', board)
      .where('account_id', '=', account)
      .executeTakeFirst();
    const before = entry?.right ?? null;
    requireSeenEntry(seen, before, right);
    if (right === null) {
      await removeEntry(transaction, { board, account, before });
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
    await this.record(transaction, {
      action: 'board.access_changed',
      board,
      actor,
      before: { person: account, value: before },
      after: { person: account, value: right },
    });
    if (right === before) return;
    const origin = { by: actor, at: this.clock.now(), subject: account };
    await recordEvent(transaction, board, { kind: 'access_changed', right }, origin);
  }

  /** Without counting what ends by itself. */
  private async hasAccess(database: Database, board: Id, account: Id): Promise<boolean> {
    return (await this.access.rightOf(board, account, database)).lasting !== 'none';
  }

  /**
   * What every member of the team may do without an entry. Refused if the board has another team or
   * default by now than the person saw.
   */
  async setMemberDefault(
    board: Id,
    actor: Id,
    right: Right,
    seen: MemberDefaultSeen,
  ): Promise<void> {
    await this.access.changeAccess(board, actor, 'manage_access', async (transaction) => {
      const { before, team } = await transaction
        .selectFrom('board')
        .select(['member_default as before', 'team_id as team'])
        .where('id', '=', board)
        .executeTakeFirstOrThrow();
      const isOtherTeam = seen.team !== undefined && seen.team !== team;
      // The same request can arrive twice.
      const isOtherDefault =
        seen.before !== undefined && before !== seen.before && before !== right;
      if (isOtherTeam || isOtherDefault) throw new ProblemException('version_mismatch');
      if (before === null) throw new ProblemException('invalid_request');
      await transaction
        .updateTable('board')
        .set({ member_default: right })
        .where('id', '=', board)
        .execute();
      await this.record(transaction, {
        action: 'board.default_changed',
        board,
        actor,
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
      await this.record(transaction, {
        action: 'board.opened_with_reason',
        board,
        actor,
        after: reason,
      });
    });
  }

  /**
   * The owner, everybody with a role that counts and everybody with an entry. Besides, whoever has used
   * a link.
   */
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
        shownPicture('account.id').as('picture'),
        'entry.access_right as entry',
        isAllowed(sql.ref('account.email')).as('canReturn'),
        isNamed.as('isNamed'),
      ])
      .where('board.id', '=', board)
      .where(sql<boolean>`(${isNamed} or ${hasUsedLinkTo(board)})`)
      .orderBy(inNameOrder('account.display_name'))
      .orderBy('account.id')
      .execute();
  }

  private async record(
    transaction: DatabaseTransaction,
    { board, ...event }: RecordedChange,
  ): Promise<void> {
    await this.audit.record(transaction, { ...event, target: { type: 'board', id: board } });
  }
}

/** Stands in the list in any case. The administration only does as part of the team. */
const isNamed = sql<boolean>`(
  account.id = board.owner_id
  or member.role in ('owner', 'admin')
  or (member.role is not null and account.role in ('owner', 'admin'))
  or entry.access_right is not null
  or project_entry.access_right is not null
) is true`;

function hasUsedLinkTo(board: Id): RawBuilder<boolean> {
  return sql<boolean>`account.id in (
    select share_link_use.account_id from share_link_use
    join share_link on share_link.id = share_link_use.link_id
    where share_link.board_id = ${board}
  )`;
}

async function removeEntry(
  transaction: Database,
  { board, account, before }: { board: Id; account: Id; before: Right | null },
): Promise<void> {
  if (before === null) throw new ProblemException('not_found');
  if (before === 'none') await requireAllowedDomain(transaction, account);
  await transaction
    .deleteFrom('board_access')
    .where('board_id', '=', board)
    .where('account_id', '=', account)
    .execute();
  await withdrawMails(transaction, account, board);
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

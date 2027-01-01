import { Injectable } from '@nestjs/common';
import { includesRight, type Id } from '@zukumi/model';
import type { AccessInvitation, InvitedPerson } from '@zukumi/model/service';
import { sql } from 'kysely';
import { AccessEntries } from '../access/access-entries.ts';
import { requireAllowedAddress } from '../access/allowed-domains.ts';
import { BoardAccess } from '../access/board-access.ts';
import type { CurrentRight } from '../access/current-right.ts';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef, shownPicture } from '../identity/people.ts';
import { OutgoingMails } from '../mail/outgoing-mails.ts';
import { Notifications } from '../notifications/notifications.ts';
import { InvitationLimit } from './invitation-limit.ts';
import { needsOf } from '../needs.ts';

interface BoardInvitationsNeeds {
  readonly access: BoardAccess;
  readonly entries: AccessEntries;
  readonly notifications: Notifications;
  readonly mails: OutgoingMails;
  readonly limit: InvitationLimit;
}
export const boardInvitationsNeeds = needsOf<BoardInvitationsNeeds>('BoardInvitations', {
  access: BoardAccess,
  entries: AccessEntries,
  notifications: Notifications,
  mails: OutgoingMails,
  limit: InvitationLimit,
});

/** Gives people of the organization access to a board and tells them about it. */
@Injectable()
export class BoardInvitations {
  private readonly access: BoardAccess;
  private readonly entries: AccessEntries;
  private readonly notifications: Notifications;
  private readonly mails: OutgoingMails;
  private readonly limit: InvitationLimit;

  constructor(
    @boardInvitationsNeeds.injected
    { access, entries, notifications, mails, limit }: BoardInvitationsNeeds,
  ) {
    this.access = access;
    this.entries = entries;
    this.notifications = notifications;
    this.mails = mails;
    this.limit = limit;
  }

  /** Never lowers what the person may do already, and never lifts a ban. */
  invite(board: Id, actor: Id, invitation: AccessInvitation): Promise<InvitedPerson> {
    return this.limit.count(actor, () => this.change(board, actor, invitation));
  }

  private change(board: Id, actor: Id, invitation: AccessInvitation): Promise<InvitedPerson> {
    return this.access.changeAccess(board, actor, 'manage_access', async (transaction) => {
      if ('email' in invitation) {
        await requireAllowedAddress(transaction, board, invitation.email);
      }
      const account = await findInvited(transaction, board, invitation);
      const person = accountRef(account);
      const before = await this.rightOf(transaction, board, account.id);
      if (isBanned(before) || includesRight(before.lasting, invitation.right)) {
        return { person, right: before.lasting };
      }
      await this.entries.write(transaction, {
        ...{ board, actor, account: account.id },
        right: invitation.right,
      });
      const told = await this.notifications.add(transaction, [
        { person: account.id, kind: 'invited', board, actor },
      ]);
      // Guests can get less than the entry says.
      const { lasting } = await this.rightOf(transaction, board, account.id);
      if (!includesRight(before.lasting, lasting)) {
        for (const notification of told) await this.mails.add(transaction, notification);
      }
      return { person, right: lasting };
    });
  }

  private async rightOf(database: Database, board: Id, account: Id): Promise<CurrentRight> {
    const right = (await this.access.rightsOf(board, [account], database)).get(account);
    if (right === undefined) throw new Error('Every person asked for has an answer');
    return right;
  }
}

function isBanned({ lasting, source }: CurrentRight): boolean {
  return lasting === 'none' && (source === 'board_entry' || source === 'project_entry');
}

async function findInvited(database: Database, board: Id, invitation: AccessInvitation) {
  // An address can have been given to somebody else, while the account from before still has it.
  const [account, another] = await database
    .selectFrom('account')
    .innerJoin('board', 'board.organization_id', 'account.organization_id')
    .select([
      'account.id',
      'account.display_name as name',
      'account.color',
      shownPicture('account.id').as('picture'),
    ])
    .where('board.id', '=', board)
    .where('account.blocked_at', 'is', null)
    .where((where) =>
      'person' in invitation
        ? where('account.id', '=', invitation.person)
        : where(sql<string>`lower(account.email)`, '=', invitation.email.toLowerCase()),
    )
    .limit(2)
    .execute();
  if (account === undefined || another !== undefined) throw new ProblemException('unknown_person');
  return account;
}

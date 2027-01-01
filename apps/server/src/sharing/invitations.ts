import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { limits, personColors, type Id, type Language, type PersonColor } from '@zukumi/model';
import type { GuestJoin, Invitation, LinkRight, ShareLink } from '@zukumi/model/service';
import { requireAllowedDomain } from '../access/allowed-domains.ts';
import { BoardAccess } from '../access/board-access.ts';
import { linkRight } from '../access/link-right.ts';
import { PresentPeople } from '../bus/present-people.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { Sessions, type Session } from '../identity/sessions.ts';
import { hashOf } from '../identity/token.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { stateOf } from './link-state.ts';
import { needsOf } from '../needs.ts';

const joinsPerHour = 200;
const hourMs = 60 * 60 * 1000;
/**
 * A link can get a later end while guests use it, but the browser would not learn that. The server ends
 * the session with the link, whatever the browser still holds. Browsers keep no cookie for longer than
 * 400 days. Whoever comes back after that joins again.
 */
const longestCookieSeconds = 400 * 24 * 60 * 60;

interface FoundLink {
  readonly id: Id;
  readonly board: Id;
  readonly boardName: string;
  /** Name of whoever can be asked about the link. */
  readonly contact: string;
  readonly right: LinkRight;
  readonly expiresAt: Date;
  readonly state: ShareLink['state'];
  readonly allowsGuests: boolean;
  readonly defaultLanguage: Language;
}

export interface JoinedGuest {
  readonly board: Id;
  /** `null` if the browser belongs to a guest of this link already. */
  readonly session: { readonly token: string; readonly lifetimeSeconds: number } | null;
}

interface InvitationsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly presentPeople: PresentPeople;
  readonly sessions: Sessions;
}
export const invitationsNeeds = needsOf<InvitationsNeeds>('Invitations', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  presentPeople: PresentPeople,
  sessions: Sessions,
});

/** What people with the secret of a link can do. Nobody else learns that the board exists. */
@Injectable()
export class Invitations {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly presentPeople: PresentPeople;
  private readonly sessions: Sessions;

  constructor(
    @invitationsNeeds.injected
    { database, clock, access, presentPeople, sessions }: InvitationsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.presentPeople = presentPeople;
    this.sessions = sessions;
  }

  async look(token: string, session: Session | null): Promise<Invitation> {
    const link = await this.find(token);
    const hasJoined = session !== null && (await this.hasJoined(link.id, session));
    if (!isOpen(link, hasJoined)) return { state: 'ended', contact: link.contact };
    return {
      state: 'open',
      boardName: link.boardName,
      invitedBy: link.contact,
      right: link.right,
      guests: link.allowsGuests ? 'allowed' : 'sign_in_first',
      defaultLanguage: link.defaultLanguage,
      you: visitorOf(session, hasJoined),
    };
  }

  /** Connects the account with the link. Returns the board, also to people who have joined before. */
  async accept(token: string, session: Session): Promise<Id> {
    const link = await this.find(token);
    const hasJoined = await this.hasJoined(link.id, session);
    if (!isOpen(link, hasJoined)) throw new ProblemException('link_ended');
    if (hasJoined) return link.board;
    if (session.role === 'link_guest') throw new ProblemException('forbidden');
    await this.access.admit(link.board, async (transaction) => {
      const current = await this.find(token, transaction);
      if (!isOpen(current, false)) throw new ProblemException('link_ended');
      // Another link gives more or lasts longer, so access that ends by itself does not count.
      const { lasting } = await this.access.rightOf(link.board, session.person.id, transaction);
      if (lasting === 'none') await requireAllowedDomain(transaction, session.person.id);
      await transaction
        .insertInto('share_link_use')
        .values({ link_id: link.id, account_id: session.person.id, used_at: this.clock.now() })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
      await markUsed(transaction, link.id);
    });
    return link.board;
  }

  async join(wish: GuestJoin, session: Session | null): Promise<JoinedGuest> {
    const { id: link, board } = await this.find(wish.token);
    // Somebody has signed in since the page was opened. A guest would take their session away.
    if (session !== null && session.role !== 'link_guest') throw new ProblemException('forbidden');
    if (session !== null && (await this.hasJoined(link, session))) {
      return { board, session: null };
    }
    if ((await this.presentPeople.guestsOn(board)).size >= limits.guestsPerBoard) {
      throw new ProblemException('too_many_guests');
    }
    return this.database.transaction().execute(async (transaction) => {
      // Makes everybody who joins at the same moment wait, so that the limit is exact.
      await transaction
        .selectFrom('share_link')
        .select('id')
        .where('id', '=', link)
        .forNoKeyUpdate()
        .execute();
      const current = await this.find(wish.token, transaction);
      if (!isOpen(current, false)) throw new ProblemException('link_ended');
      if (!current.allowsGuests) throw new ProblemException('forbidden');
      const guest = await this.insertGuest(transaction, link, wish);
      await markUsed(transaction, link);
      return {
        board,
        session: {
          token: await this.sessions.startForGuest(transaction, guest, current.expiresAt),
          lifetimeSeconds: longestCookieSeconds,
        },
      };
    });
  }

  private async insertGuest(
    transaction: Database,
    link: Id,
    { name, language }: GuestJoin,
  ): Promise<Id> {
    const now = this.clock.now();
    const { all, recent } = await transaction
      .selectFrom('guest')
      .select(({ fn }) => [
        fn.countAll<number>().as('all'),
        fn
          .countAll<number>()
          .filterWhere('created_at', '>', new Date(now.getTime() - hourMs))
          .as('recent'),
      ])
      .where('link_id', '=', link)
      .executeTakeFirstOrThrow();
    if (recent >= joinsPerHour) throw new ProblemException('too_many_guests');
    const id = randomUUID();
    await transaction
      .insertInto('guest')
      .values({
        id,
        link_id: link,
        name,
        color: colorOf(all),
        preferences: JSON.stringify({ language }),
        created_at: now,
        seen_at: now,
      })
      .execute();
    return id;
  }

  private async find(token: string, database: Database = this.database): Promise<FoundLink> {
    const now = this.clock.now();
    const row = await database
      .selectFrom('share_link as link')
      .innerJoin('board', 'board.id', 'link.board_id')
      .innerJoin('organization', 'organization.id', 'board.organization_id')
      .leftJoin('account as owner', 'owner.id', 'board.owner_id')
      .leftJoin('team', 'team.id', 'board.team_id')
      .leftJoinLateral(
        (query) =>
          query
            .selectFrom('team_member as member')
            .innerJoin('account', 'account.id', 'member.account_id')
            .select('account.display_name')
            .whereRef('member.team_id', '=', 'board.team_id')
            .where('member.role', '=', 'owner')
            .where('account.blocked_at', 'is', null)
            .orderBy('account.display_name')
            .limit(1)
            .as('team_owner'),
        (join) => join.onTrue(),
      )
      // Nobody can reach a person who is blocked or gone, so an owner of the board takes over.
      .leftJoin('account as creator', (join) =>
        join.onRef('creator.id', '=', 'link.created_by').on('creator.blocked_at', 'is', null),
      )
      .select([
        'link.id',
        linkRight('link', 'organization.highest_link_right', now).as('right'),
        'link.expires_at as expiresAt',
        'link.unused_until as unusedUntil',
        'link.revoked_at as revokedAt',
        'link.replaced_at as replacedAt',
        'board.id as board',
        'board.name as boardName',
        'creator.display_name as creator',
        'owner.display_name as owner',
        'team_owner.display_name as teamOwner',
        'team.name as team',
        'organization.allows_guests as allowsGuests',
        'organization.default_language as defaultLanguage',
      ])
      .where('link.token_hash', '=', hashOf(token))
      .where('board.trashed_at', 'is', null)
      .executeTakeFirst();
    if (row === undefined) throw new ProblemException('not_found');
    const { creator, owner, teamOwner, team, ...link } = row;
    const contact = creator ?? owner ?? teamOwner ?? team ?? '';
    return { ...link, contact, state: stateOf(row, now) };
  }

  private async hasJoined(link: Id, { person, role }: Session): Promise<boolean> {
    const query =
      role === 'link_guest'
        ? this.database
            .selectFrom('guest')
            .select('link_id')
            .where('link_id', '=', link)
            .where('id', '=', person.id)
        : this.database
            .selectFrom('share_link_use')
            .select('link_id')
            .where('link_id', '=', link)
            .where('account_id', '=', person.id);
    return (await query.executeTakeFirst()) !== undefined;
  }
}

/** From now on the link no longer lapses. */
async function markUsed(transaction: Database, link: Id): Promise<void> {
  await transaction
    .updateTable('share_link')
    .set({ unused_until: null })
    .where('id', '=', link)
    .where('unused_until', 'is not', null)
    .execute();
}

function isOpen({ state }: FoundLink, hasJoined: boolean): boolean {
  return state === 'active' || (state === 'replaced' && hasJoined);
}

function visitorOf(
  session: Session | null,
  hasJoined: boolean,
): Extract<Invitation, { state: 'open' }>['you'] {
  if (session === null) return 'unknown';
  if (session.role !== 'link_guest') return 'signed_in';
  return hasJoined ? 'guest_of_this_link' : 'unknown';
}

/** Guests who join one after the other get different colours. */
function colorOf(position: number): PersonColor {
  const color = personColors[position % personColors.length];
  if (color === undefined) throw new Error('There are no colours for people');
  return color;
}

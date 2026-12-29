import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  longestLinkDaysInOldTabs,
  usualUnusedHours,
  type BoardSharing,
  type CreatedLink,
  type ShareLinkCreate,
} from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import { linkRight } from '../access/link-right.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { recordEvent } from '../events/record-event.ts';
import { ProblemException } from '../http/problem.ts';
import {
  formerMemberRef,
  guestRetentionMs,
  knownPeople,
  type NamedPerson,
} from '../identity/people.ts';
import { createToken, hashOf } from '../identity/token.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { linkLimitsOf } from './link-limits.ts';
import { stateOf } from './link-state.ts';
import { termsFor, unusedUntil, withinLimits, type LinkTerms } from './link-terms.ts';
import { Inject } from '../inject.ts';

interface NewLink extends LinkTerms {
  /** Then it lapses, unless somebody uses it before. */
  readonly waitsUntil: Date;
}

/** Links of a board, for people who may share it. */
@Injectable()
export class ShareLinks {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly auditLog: AuditLog;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(AuditLog) auditLog: AuditLog,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.auditLog = auditLog;
  }

  /** Whoever may share the board has to be checked before. */
  async sharingOf(board: Id): Promise<BoardSharing> {
    const [links, people, { right, days }] = await Promise.all([
      this.linksOf(board),
      this.peopleOf(board),
      linkLimitsOf(this.database, board),
    ]);
    const limits = { right, days: Math.min(days, longestLinkDaysInOldTabs), longestDays: days };
    return { links, people, limits };
  }

  /** A right above the limit of the organization is lowered when the link is used. */
  create(board: Id, creator: NamedPerson, wish: ShareLinkCreate): Promise<CreatedLink> {
    return this.access.change(board, creator.id, 'manage_access', async (transaction) => {
      const now = this.clock.now();
      const terms = termsFor(wish, await linkLimitsOf(transaction, board), now);
      const waitsUntil = unusedUntil(wish.unusedHours ?? usualUnusedHours, now);
      return this.insert(transaction, board, creator, { ...terms, waitsUntil });
    });
  }

  /** Whoever came through the old link stays, but it admits nobody new. */
  replace(board: Id, creator: NamedPerson, link: Id): Promise<CreatedLink> {
    return this.access.change(board, creator.id, 'manage_access', async (transaction) => {
      const now = this.clock.now();
      const old = await transaction
        .selectFrom('share_link')
        .select([
          'access_right as right',
          'expires_at as expiresAt',
          'view_only_from as viewOnlyFrom',
          'unused_until as unusedUntil',
          'revoked_at as revokedAt',
          'replaced_at as replacedAt',
        ])
        .where('id', '=', link)
        .where('board_id', '=', board)
        .executeTakeFirst();
      if (old === undefined) throw new ProblemException('not_found');
      if (stateOf(old, now) !== 'active') throw new ProblemException('link_ended');
      await transaction
        .updateTable('share_link')
        .set({ replaced_at: now })
        .where('id', '=', link)
        .execute();
      await this.auditLog.record(transaction, {
        actor: creator.id,
        action: 'link.replaced',
        target: { type: 'link', id: link },
      });
      const terms = withinLimits(old, await linkLimitsOf(transaction, board), now);
      const waitsUntil = unusedUntil(usualUnusedHours, now);
      return this.insert(transaction, board, creator, { ...terms, waitsUntil });
    });
  }

  async revoke(board: Id, actor: Id, link: Id): Promise<void> {
    await this.access.changeAccess(board, actor, 'manage_access', async (transaction) => {
      const found = await transaction
        .selectFrom('share_link')
        .select(['access_right as right', 'revoked_at as revokedAt'])
        .where('id', '=', link)
        .where('board_id', '=', board)
        .executeTakeFirst();
      if (found === undefined) throw new ProblemException('not_found');
      if (found.revokedAt !== null) return;
      await transaction
        .updateTable('share_link')
        .set({ revoked_at: this.clock.now() })
        .where('id', '=', link)
        .execute();
      await this.auditLog.record(transaction, {
        actor,
        action: 'link.revoked',
        target: { type: 'link', id: link },
        before: found.right,
      });
      const origin = { by: actor, at: this.clock.now() };
      await recordEvent(transaction, board, { kind: 'link_revoked' }, origin);
    });
  }

  private async insert(
    transaction: DatabaseTransaction,
    board: Id,
    creator: NamedPerson,
    { right, expiresAt, viewOnlyFrom, waitsUntil }: NewLink,
  ): Promise<CreatedLink> {
    const id = randomUUID();
    const token = createToken();
    await transaction
      .insertInto('share_link')
      .values({
        id,
        board_id: board,
        token_hash: hashOf(token),
        access_right: right,
        created_by: creator.id,
        created_at: this.clock.now(),
        expires_at: expiresAt,
        view_only_from: viewOnlyFrom,
        unused_until: waitsUntil,
      })
      .execute();
    await this.auditLog.record(transaction, {
      actor: creator.id,
      action: 'link.created',
      target: { type: 'link', id },
      after: right,
    });
    const origin = { by: creator.id, at: this.clock.now() };
    await recordEvent(transaction, board, { kind: 'link_created', right }, origin);
    const link = {
      id,
      right,
      chosenRight: right,
      expiresAt: expiresAt.toISOString(),
      viewOnlyFrom: viewOnlyFrom?.toISOString() ?? null,
      unusedUntil: waitsUntil.toISOString(),
      createdBy: creator,
      usedBy: 0,
      state: 'active',
    } as const;
    return { link, token };
  }

  /** Newest first. Links that ended long ago are left out. */
  private async linksOf(board: Id): Promise<BoardSharing['links']> {
    const now = this.clock.now();
    const rows = await this.database
      .selectFrom('share_link as link')
      .innerJoin('board', 'board.id', 'link.board_id')
      .innerJoin('organization', 'organization.id', 'board.organization_id')
      .select((builder) => [
        'link.id',
        linkRight('link', 'organization.highest_link_right', now).as('right'),
        'link.access_right as chosenRight',
        'link.expires_at as expiresAt',
        'link.view_only_from as viewOnlyFrom',
        'link.unused_until as unusedUntil',
        'link.revoked_at as revokedAt',
        'link.replaced_at as replacedAt',
        'link.created_by as creator',
        builder
          .selectFrom('guest')
          .select(builder.fn.countAll<number>().as('count'))
          .whereRef('guest.link_id', '=', 'link.id')
          .as('guests'),
        builder
          .selectFrom('share_link_use as use')
          .select(builder.fn.countAll<number>().as('count'))
          .whereRef('use.link_id', '=', 'link.id')
          .as('accounts'),
      ])
      .where('link.board_id', '=', board)
      .where('link.expires_at', '>', new Date(now.getTime() - guestRetentionMs))
      .orderBy('link.created_at', 'desc')
      .orderBy('link.id')
      .execute();
    const creators = await knownPeople(
      this.database,
      rows.map(({ creator }) => creator),
      now,
    );
    return rows.map((row) => ({
      id: row.id,
      right: row.right,
      chosenRight: row.chosenRight,
      expiresAt: row.expiresAt.toISOString(),
      viewOnlyFrom: row.viewOnlyFrom?.toISOString() ?? null,
      unusedUntil: row.unusedUntil?.toISOString() ?? null,
      createdBy: creators.get(row.creator)?.ref ?? formerMemberRef(row.creator),
      usedBy: (row.guests ?? 0) + (row.accounts ?? 0),
      state: stateOf(row, now),
    }));
  }

  private async peopleOf(board: Id): Promise<BoardSharing['people']> {
    const candidates = await this.database
      .selectFrom('guest')
      .innerJoin('share_link as link', 'link.id', 'guest.link_id')
      .select('guest.id')
      .where('link.board_id', '=', board)
      .where('guest.removed_at', 'is', null)
      .union(
        this.database
          .selectFrom('share_link_use as use')
          .innerJoin('share_link as link', 'link.id', 'use.link_id')
          .select('use.account_id as id')
          .where('link.board_id', '=', board),
      )
      .execute();
    const ids = candidates.map(({ id }) => id);
    const [rights, known] = await Promise.all([
      this.access.rightsOf(board, ids),
      knownPeople(this.database, ids, this.clock.now()),
    ]);
    return [...rights].flatMap(([id, { right, link, withoutLink }]) => {
      const person = known.get(id)?.ref;
      // A link gives neither nothing nor everything.
      if (person === undefined || link === null || right === 'none' || right === 'full') return [];
      return [{ person, right, link, withoutLink }];
    });
  }
}

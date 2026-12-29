import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import type { ShareLinkCreate } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import type { RecordedLink } from '../audit/audit-event.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { DatabaseTransaction } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { Inject } from '../inject.ts';
import { CLOCK } from '../tokens.ts';
import { linkLimitsOf } from './link-limits.ts';
import { stateOf } from './link-state.ts';
import { termsFor, unusedUntil, type LinkTerms } from './link-terms.ts';

/** Gives a link other terms while people use it. */
@Injectable()
export class LinkChanges {
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly auditLog: AuditLog;

  constructor(
    @Inject(CLOCK) clock: Clock,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(AuditLog) auditLog: AuditLog,
  ) {
    this.clock = clock;
    this.access = access;
    this.auditLog = auditLog;
  }

  /** Applies at once, also to everybody who has the board open through the link. */
  async change(board: Id, actor: Id, link: Id, wish: ShareLinkCreate): Promise<void> {
    await this.access.changeAccess(board, actor, 'manage_access', async (transaction) => {
      const now = this.clock.now();
      const before = await this.usable(transaction, board, link);
      const terms = termsFor(wish, await linkLimitsOf(transaction, board), now, before);
      const { unusedHours } = wish;
      await transaction
        .updateTable('share_link')
        .set({
          access_right: terms.right,
          expires_at: terms.expiresAt,
          view_only_from: terms.viewOnlyFrom,
          ...(before.unusedUntil !== null &&
            unusedHours !== undefined && { unused_until: unusedUntil(unusedHours, now) }),
        })
        .where('id', '=', link)
        .execute();
      await keepSessionsUntil(transaction, link, terms.expiresAt);
      await this.auditLog.record(transaction, {
        actor,
        action: 'link.changed',
        target: { type: 'link', id: link },
        before: recorded(before),
        after: recorded(terms),
      });
    });
  }

  private async usable(
    transaction: DatabaseTransaction,
    board: Id,
    link: Id,
  ): Promise<LinkTerms & { readonly unusedUntil: Date | null }> {
    const found = await transaction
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
      // Nobody can join meanwhile, otherwise the link would wait for its first person again.
      .forNoKeyUpdate()
      .executeTakeFirst();
    if (found === undefined) throw new ProblemException('not_found');
    const state = stateOf(found, this.clock.now());
    if (state !== 'active' && state !== 'replaced') throw new ProblemException('link_ended');
    return found;
  }
}

function recorded({ right, expiresAt, viewOnlyFrom }: LinkTerms): RecordedLink {
  return {
    right,
    expiresAt: expiresAt.toISOString(),
    viewOnlyFrom: viewOnlyFrom?.toISOString() ?? null,
  };
}

/** The sessions of guests are deleted by their own end. */
async function keepSessionsUntil(
  transaction: DatabaseTransaction,
  link: Id,
  end: Date,
): Promise<void> {
  await transaction
    .updateTable('session')
    .set({ expires_at: end })
    .where('guest_id', 'in', (query) =>
      query.selectFrom('guest').select('id').where('link_id', '=', link),
    )
    .execute();
}

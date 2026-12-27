import { Inject, Injectable } from '@nestjs/common';
import { isGuest, type Id } from '@zukumi/model';
import { BoardAccess } from '../access/board-access.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK } from '../tokens.ts';
import { Moderation } from '../workshop/moderation.ts';

@Injectable()
export class Guests {
  constructor(
    @Inject(BoardAccess) private readonly access: BoardAccess,
    @Inject(Moderation) private readonly moderation: Moderation,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(AuditLog) private readonly auditLog: AuditLog,
  ) {}

  /**
   * Ends the access of one guest at once, for everybody who may moderate. What the guest has written
   * stays.
   */
  async remove(board: Id, { person, role }: Session, guest: Id): Promise<void> {
    await this.access.changeAccess(board, person.id, 'edit_objects', async (transaction, right) => {
      const candidate = { id: person.id, right, isGuest: isGuest(role) };
      if (!(await this.moderation.isAllowed(board, candidate, transaction))) {
        throw new ProblemException('forbidden');
      }
      const { numUpdatedRows } = await transaction
        .updateTable('guest')
        .set({ removed_at: this.clock.now() })
        .where('id', '=', guest)
        .where('removed_at', 'is', null)
        .where('link_id', 'in', (query) =>
          query.selectFrom('share_link').select('id').where('board_id', '=', board),
        )
        .executeTakeFirst();
      if (numUpdatedRows === 0n) throw new ProblemException('not_found');
      await this.auditLog.record(transaction, {
        actor: person.id,
        action: 'board.guest_removed',
        target: { type: 'board', id: board },
        before: { type: 'guest', id: guest },
      });
    });
  }
}

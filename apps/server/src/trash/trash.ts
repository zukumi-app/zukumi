import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { idSchema, limits, type Id } from '@zukumi/model';
import type { BoardErase, Page, TrashedBoard } from '@zukumi/model/service';
import { z } from 'zod';
import { BoardAccess } from '../access/board-access.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import { isBehind } from '../database/behind.ts';
import type { Database } from '../database/database.ts';
import { recordEvent } from '../events/record-event.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { known, placesOf } from '../workspace/places.ts';
import { Inject } from '../inject.ts';

const dayMs = 24 * 60 * 60 * 1000;

const positionSchema = z.object({
  trashedAt: z.iso.datetime().transform((time) => new Date(time)),
  id: idSchema,
});

/** Boards nobody can open any more, until somebody brings them back or they are deleted for good. */
@Injectable()
export class Trash {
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

  /** Last thrown away first. */
  async list(account: Id, cursor: string | undefined): Promise<Page<TrashedBoard>> {
    const after = decodeCursor(positionSchema, cursor);
    const position = after === null ? null : { at: after.trashedAt, id: after.id };
    const rows = await this.database
      .selectFrom('board')
      .innerJoin('organization', 'organization.id', 'board.organization_id')
      .select((builder) => [
        'board.id',
        'board.name',
        'organization.trash_days as trashDays',
        builder.ref('board.trashed_at').$notNull().as('trashedAt'),
        builder
          .exists(
            builder
              .selectFrom('deletion_order')
              .select('deletion_order.id')
              .whereRef('deletion_order.board_id', '=', 'board.id')
              .where('deletion_order.kind', '=', 'board'),
          )
          .$castTo<boolean>()
          .as('isErasing'),
      ])
      .where((builder) => this.access.isRestorable(builder, account))
      .where(isBehind(position, 'board.trashed_at', 'board.id'))
      .orderBy('board.trashed_at', 'desc')
      .orderBy('board.id')
      .limit(limits.itemsPerPage + 1)
      .execute();
    const places = await placesOf(
      this.database,
      rows.map(({ id }) => id),
      account,
    );
    return toPage(
      rows,
      limits.itemsPerPage,
      ({ id, name, trashDays, trashedAt, isErasing: erasing }) => ({
        id,
        name,
        place: known(places, id),
        trashedAt: trashedAt.toISOString(),
        deletionAt: new Date(trashedAt.getTime() + trashDays * dayMs).toISOString(),
        isErasing: erasing,
      }),
      ({ id, trashedAt }) => ({ id, trashedAt }),
    );
  }

  /** Everybody who has the board open loses it at once. */
  async discard(board: Id, account: Id): Promise<void> {
    await this.access.changeAccess(board, account, 'delete_board', async (transaction) => {
      const now = this.clock.now();
      await setTrashed(transaction, board, now);
      await recordEvent(transaction, board, { kind: 'trashed' }, { by: account, at: now });
    });
  }

  async restore(board: Id, account: Id): Promise<void> {
    await this.access.changeAccess(
      board,
      account,
      { action: 'delete_board', shelf: 'in_trash' },
      async (transaction) => {
        if (await isErasing(transaction, board)) throw new ProblemException('not_found');
        await setTrashed(transaction, board, null);
        const origin = { by: account, at: this.clock.now() };
        await recordEvent(transaction, board, { kind: 'taken_from_trash' }, origin);
      },
    );
  }

  /**
   * Orders the deletion, once for each board. An order of the keeper does not count, because it can be
   * withdrawn. Refuses if the board is not in the trash as confirmed.
   */
  async erase(board: Id, account: Id, { name, trashedAt }: BoardErase): Promise<void> {
    await this.access.change(
      board,
      account,
      { action: 'delete_board', shelf: 'in_trash' },
      async (transaction) => {
        const stored = await transaction
          .selectFrom('board')
          .select(['name', 'trashed_at'])
          .where('id', '=', board)
          .executeTakeFirstOrThrow();
        if (stored.trashed_at?.getTime() !== Date.parse(trashedAt ?? '')) {
          throw new ProblemException('version_mismatch');
        }
        if (stored.name !== name) throw new ProblemException('invalid_request');
        if (await isOrderedByHand(transaction, board)) return;
        await transaction
          .insertInto('deletion_order')
          .values({
            id: randomUUID(),
            kind: 'board',
            target: board,
            board_id: board,
            ordered_by: account,
            ordered_at: this.clock.now(),
          })
          .execute();
        await this.auditLog.record(transaction, {
          actor: account,
          action: 'board.erased',
          target: { type: 'board', id: board },
        });
      },
    );
  }
}

async function setTrashed(transaction: Database, board: Id, trashedAt: Date | null): Promise<void> {
  await transaction
    .updateTable('board')
    .set({ trashed_at: trashedAt })
    .where('id', '=', board)
    .execute();
}

/** Needs the lock of the board. */
async function isErasing(transaction: Database, board: Id): Promise<boolean> {
  return (await ordersFor(transaction, board)).length > 0;
}

/** Needs the lock of the board. */
async function isOrderedByHand(transaction: Database, board: Id): Promise<boolean> {
  const orders = await ordersFor(transaction, board);
  return orders.some(({ orderedBy }) => orderedBy !== null);
}

async function ordersFor(
  transaction: Database,
  board: Id,
): Promise<{ readonly orderedBy: Id | null }[]> {
  return transaction
    .selectFrom('deletion_order')
    .select('ordered_by as orderedBy')
    .where('board_id', '=', board)
    .where('kind', '=', 'board')
    .execute();
}

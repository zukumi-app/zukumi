import type { Id } from '@zukumi/model';
import type { Database } from '../database/database.ts';
import type { BoardFiles } from './board-files.ts';
import { OrderRefused, type DeletionOrder, type OrderHandler } from './deletion-order.ts';
import { eraseBoard, withdrawIfEarly } from './erase-board.ts';
import { eraseFiles } from './erase-files.ts';
import { eraseEverywhere, eraseFromVersions } from './erase-objects.ts';
import type { OrderKind } from './tables.ts';

/** A kind without a handler is refused, so nothing is ever deleted unchecked. */
const handlers: Readonly<Partial<Record<OrderKind, OrderHandler>>> = {
  board: eraseBoard,
  objects: eraseEverywhere,
};

const longestPauseMs = 60 * 60_000;

export interface ExecutedOrder {
  readonly id: Id;
  readonly kind: OrderKind;
  /** `null` if everything is deleted or the order is withdrawn. */
  readonly failure: unknown;
  /** The time was not over any more, so nothing is deleted and the order is gone. */
  readonly isWithdrawn: boolean;
}

/** Executes the oldest order that is due. Returns `null` if there is none. */
export async function executeNextOrder(
  database: Database,
  files: BoardFiles,
  now: Date,
): Promise<ExecutedOrder | null> {
  const order = await database
    .selectFrom('deletion_order')
    .selectAll()
    .where('finished_at', 'is', null)
    .where((where) =>
      where.or([where('next_attempt_at', 'is', null), where('next_attempt_at', '<=', now)]),
    )
    .orderBy('ordered_at')
    .limit(1)
    .executeTakeFirst();
  if (order === undefined) return null;
  const { id, kind } = order;
  try {
    const isWithdrawn = await execute(database, files, order, now);
    return { id, kind, failure: null, isWithdrawn };
  } catch (failure) {
    await postpone(database, order, now);
    return { id, kind, failure, isWithdrawn: false };
  }
}

/**
 * Either everything is deleted and the order is done, or nothing has happened. There are two exceptions:
 * the pictures of a board go when it can no longer be brought back, and versions are cleaned one by one
 * before the rest. The order stays open until the end, so that the next attempt finishes what was
 * interrupted. Tells whether the order was withdrawn instead.
 */
async function execute(
  database: Database,
  files: BoardFiles,
  order: DeletionOrder,
  now: Date,
): Promise<boolean> {
  if (order.kind === 'files') {
    await eraseFiles(database, files, order.target);
    await finish(database, order, now);
    return false;
  }
  const handler = handlers[order.kind];
  if (handler === undefined) throw new OrderRefused('unknown_kind');
  const hasFiles = order.kind === 'board';
  if (order.kind === 'objects') await eraseFromVersions(database, order);
  const isWithdrawn = await database.transaction().execute(async (transaction) => {
    if (order.kind === 'board' && (await withdrawIfEarly(transaction, order))) return true;
    await handler(transaction, order);
    if (!hasFiles) await finish(transaction, order, now);
    return false;
  });
  if (isWithdrawn || !hasFiles) return isWithdrawn;
  await files.erase(order.target);
  await finish(database, order, now);
  return false;
}

async function finish(database: Database, { id }: DeletionOrder, now: Date): Promise<void> {
  await database
    .updateTable('deletion_order')
    .set({ finished_at: now })
    .where('id', '=', id)
    .execute();
}

/** Waits longer after every attempt, so that an order that never succeeds blocks no other. */
async function postpone(
  database: Database,
  { id, attempts }: DeletionOrder,
  now: Date,
): Promise<void> {
  const pause = Math.min(1000 * 2 ** attempts, longestPauseMs);
  await database
    .updateTable('deletion_order')
    .set({ attempts: attempts + 1, next_attempt_at: new Date(now.getTime() + pause) })
    .where('id', '=', id)
    .execute();
}

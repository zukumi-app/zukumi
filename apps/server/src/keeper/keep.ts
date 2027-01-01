import { setTimeout as pause } from 'node:timers/promises';
import type { LoggerService } from '@nestjs/common';
import { sql } from 'kysely';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { describeError } from '../log.ts';
import type { BoardFiles } from './board-files.ts';
import { OrderRefused } from './deletion-order.ts';
import { eraseDueAccounts } from './erase-account.ts';
import { executeNextOrder } from './execute-orders.ts';
import { eraseOwnerlessFiles } from './ownerless-files.ts';
import { runRetentionIfDue } from './retention-run.ts';
import { eraseLeftFiles, eraseUnusedPictures } from './unused-pictures.ts';

const pauseMs = 2000;
/** Otherwise an account that cannot be deleted would fill the log. */
const pauseAfterFailedAccountMs = 60_000;

export interface Keeping {
  readonly database: Database;
  readonly files: BoardFiles;
  readonly clock: Clock;
  readonly logger: LoggerService;
}

/** Deletes by order, by period and accounts until the signal comes. Finishes the step it is working on. */
export async function keep(keeping: Keeping, signal: AbortSignal): Promise<void> {
  let accountsFrom = new Date(0);
  while (!signal.aborted) {
    try {
      await deleteByPeriod(keeping);
      await deleteByOrder(keeping, signal);
      const now = await safeNow(keeping.database, keeping.clock);
      if (now >= accountsFrom && !(await deleteAccounts(keeping, now))) {
        accountsFrom = new Date(now.getTime() + pauseAfterFailedAccountMs);
      }
    } catch (error) {
      keeping.logger.error('keeper interrupted', describeError(error));
    }
    await pause(pauseMs, undefined, { signal }).catch((error: unknown) => {
      if (!signal.aborted) throw error;
    });
  }
}

async function deleteByPeriod(keeping: Keeping): Promise<void> {
  const { database, clock, logger } = keeping;
  const now = await safeNow(database, clock);
  const result = await runRetentionIfDue(database, now);
  if (result === null) return;
  for (const { rule, error } of result.failures) {
    logger.error('retention rule failed', { rule, ...describeError(error) });
  }
  logger.log('retention completed', result.counts);
  await deletePictures(keeping, now, 'daily');
  await deleteOwnerless(keeping, now);
  await deleteUnfinished(keeping, now);
}

async function deleteUnfinished({ files, logger }: Keeping, now: Date): Promise<void> {
  try {
    const count = await files.eraseUnfinished(now);
    if (count > 0) logger.log('unfinished picture files deleted', { count });
  } catch (error) {
    logger.error('picture deletion failed', describeError(error));
  }
}

async function deleteOwnerless({ database, files, logger }: Keeping, now: Date): Promise<void> {
  const { count, failures } = await eraseOwnerlessFiles(database, files, now);
  if (count > 0) logger.log('pictures without an owner deleted', { count });
  for (const failure of failures) {
    logger.error('picture deletion failed', describeError(failure));
  }
}

/** After an order only on the boards with something to delete, once a day everywhere. */
async function deletePictures(
  { database, files, logger }: Keeping,
  now: Date,
  occasion: 'daily' | 'ordered',
): Promise<void> {
  const pictures = await eraseUnusedPictures(database, now);
  const left = await eraseLeftFiles(
    database,
    files,
    now,
    occasion === 'daily' ? null : pictures.boards,
  );
  if (pictures.count > 0) logger.log('unused pictures deleted', { count: pictures.count });
  if (left.count > 0) logger.log('picture files deleted', { count: left.count });
  for (const failure of [...pictures.failures, ...left.failures]) {
    logger.error('picture deletion failed', describeError(failure));
  }
}

/** The earlier of two clocks. A wrong one may delete something late, but nothing too early. */
async function safeNow(database: Database, clock: Clock): Promise<Date> {
  const { rows } = await sql<{ now: Date }>`
    select least(${clock.now()}::timestamptz, now()) as now
  `.execute(database);
  return rows[0]?.now ?? clock.now();
}

async function deleteByOrder(keeping: Keeping, signal: AbortSignal): Promise<void> {
  const { database, files, clock, logger } = keeping;
  while (!signal.aborted) {
    const order = await executeNextOrder(database, files, clock.now());
    if (order === null) return;
    const { id, kind, failure, isWithdrawn } = order;
    if (isWithdrawn) logger.log('order withdrawn', { order: id, kind });
    else if (failure === null) {
      logger.log('order executed', { order: id, kind });
      if (kind === 'objects')
        await deletePictures(keeping, await safeNow(database, clock), 'ordered');
    } else if (failure instanceof OrderRefused) {
      logger.error('order refused', { order: id, kind, reason: failure.code });
    } else logger.error('order failed', { order: id, kind, ...describeError(failure) });
  }
}

/** Tells whether nothing has failed. The log names nobody. */
async function deleteAccounts({ database, logger }: Keeping, now: Date): Promise<boolean> {
  const { erased, failures } = await eraseDueAccounts(database, now);
  if (erased > 0) logger.log('accounts deleted', { count: erased });
  for (const failure of failures) {
    if (failure instanceof OrderRefused) {
      logger.error('account deletion refused', { reason: failure.code });
    } else logger.error('account deletion failed', describeError(failure));
  }
  return failures.length === 0;
}

import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { AuditLog } from '../audit/audit-log.ts';
import type { DatabaseTransaction } from '../database/database.ts';

/** Keeps anybody from filling the log, and still shows how long the attempts go on. */
const quietMs = 10 * 60 * 1000;

/**
 * Records that somebody could not sign in, for each account at most once in this time. All attempts
 * without an account count as one. What was entered never gets here.
 */
export async function recordFailedSignIn(
  transaction: DatabaseTransaction,
  auditLog: AuditLog,
  { account, now }: { readonly account: Id | null; readonly now: Date },
): Promise<void> {
  const { rows } = await sql<{ isFree: boolean }>`
    select pg_try_advisory_xact_lock(
      hashtextextended(${`sign_in_failed/${account ?? 'unknown'}`}, 0)
    ) as "isFree"
  `.execute(transaction);
  // Another attempt is recording the same at this moment.
  if (rows[0]?.isFree !== true) return;
  const recent = await transaction
    .selectFrom('audit_event')
    .select('id')
    .where('action', '=', 'sign_in_failed')
    .where('target_id', 'is not distinct from', account)
    .where('happened_at', '>', new Date(now.getTime() - quietMs))
    .limit(1)
    .executeTakeFirst();
  if (recent !== undefined) return;
  await auditLog.record(transaction, {
    actor: null,
    action: 'sign_in_failed',
    target: { type: 'account', id: account },
  });
}

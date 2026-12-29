import type { Id, Role } from '@zukumi/model';
import { noteChangedAccount } from '../administration/account-rules.ts';
import type { AuditLog } from '../audit/audit-log.ts';
import type { Database } from '../database/database.ts';

/** Somebody who has signed in and could own the installation. */
export interface PossibleOwner {
  readonly id: Id;
  readonly name: string;
  /** `null` if the provider has verified none. */
  readonly email: string | null;
  readonly role: Role;
  readonly since: Date;
}

export type OwnerRefusal = 'has_owner' | 'not_possible';

export class OwnerRefused extends Error {
  override readonly name = 'OwnerRefused';
  readonly reason: OwnerRefusal;

  constructor(reason: OwnerRefusal) {
    super(`Nobody was made the owner: ${reason}`);
    this.reason = reason;
  }
}

/** Earliest first, without anybody who is locked. Throws if there is an owner already. */
export async function possibleOwners(database: Database): Promise<PossibleOwner[]> {
  await requireNoOwner(database);
  return database
    .selectFrom('account')
    .select(['id', 'display_name as name', 'email', 'role', 'created_at as since'])
    .where('blocked_at', 'is', null)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
}

/** For an installation whose first owner cannot prove an address. Throws if there is one already. */
export async function makeFirstOwner(
  database: Database,
  auditLog: AuditLog,
  account: Id,
): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    // Signing in and the administration wait here as well, so there are never two first owners.
    await transaction.selectFrom('organization').select('id').forNoKeyUpdate().execute();
    await requireNoOwner(transaction);
    const known = await transaction
      .selectFrom('account')
      .select('role')
      .where('id', '=', account)
      .where('blocked_at', 'is', null)
      .forNoKeyUpdate()
      .executeTakeFirst();
    if (known === undefined) throw new OwnerRefused('not_possible');
    await transaction
      .updateTable('account')
      .set({ role: 'owner' })
      .where('id', '=', account)
      .execute();
    await transaction.updateTable('organization').set({ first_owner_email: null }).execute();
    await noteChangedAccount(transaction, account, { isAdministrationAffected: true });
    await auditLog.record(transaction, {
      actor: null,
      action: 'account.role_changed',
      target: { type: 'account', id: account },
      before: known.role,
      after: 'owner',
    });
  });
}

async function requireNoOwner(database: Database): Promise<void> {
  const owner = await database
    .selectFrom('account')
    .select('id')
    .where('role', '=', 'owner')
    .limit(1)
    .executeTakeFirst();
  if (owner !== undefined) throw new OwnerRefused('has_owner');
}

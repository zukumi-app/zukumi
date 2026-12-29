import { randomInt, randomUUID } from 'node:crypto';
import { personColors, type Id, type Role } from '@zukumi/model';
import { sql } from 'kysely';
import { noteChangedAccount } from '../administration/account-rules.ts';
import type { AuditLog } from '../audit/audit-log.ts';
import type { DatabaseTransaction } from '../database/database.ts';
import type { ExternalIdentity } from './identity-provider.ts';
import { isAdministrator } from './roles.ts';

interface AdmittedAccount {
  readonly account: Id;
  /** `null` for an account that has just been made. */
  readonly formerRole: Role | null;
  readonly role: Role;
}

/**
 * Renews the name, the address and the role of an account, or creates it. Tells whether the person may
 * sign in. Where accounts are made in advance, there is nothing to decide.
 */
export async function admitAccount(
  transaction: DatabaseTransaction,
  auditLog: AuditLog,
  identity: ExternalIdentity | null,
  now: Date,
): Promise<boolean> {
  if (identity?.profile === undefined) return true;
  const admitted = await decide(transaction, identity, now);
  if (admitted === null) return false;
  const { account, formerRole, role } = admitted;
  if (formerRole === role) return true;
  const target = { type: 'account', id: account } as const;
  if (formerRole === null) {
    await auditLog.record(transaction, {
      actor: null,
      action: 'account.created',
      target,
      after: role,
    });
    return true;
  }
  await noteChangedAccount(transaction, account, {
    isAdministrationAffected: isAdministrator(formerRole) || isAdministrator(role),
  });
  await auditLog.record(transaction, {
    actor: null,
    action: 'account.role_changed',
    target,
    before: formerRole,
    after: role,
  });
  return true;
}

/** The database decides, because the role of the server may not change accounts at will. */
async function decide(
  transaction: DatabaseTransaction,
  { issuer, subject, displayName, profile }: ExternalIdentity,
  now: Date,
): Promise<AdmittedAccount | null> {
  if (profile === undefined) return null;
  const { isNamed, email, isEmailRefuted, admission, role } = profile;
  const color = personColors[randomInt(personColors.length)] ?? 'ocean';
  const { rows } = await sql<AdmittedAccount>`
    select admitted as account, former_role as "formerRole", present_role as role
    from admit_account(
      ${randomUUID()}::uuid, ${issuer}, ${subject}, ${displayName}, ${isNamed}, ${email},
      ${isEmailRefuted}, ${color}, ${admission}, ${role}, ${now}::timestamptz
    )
  `.execute(transaction);
  return rows[0] ?? null;
}

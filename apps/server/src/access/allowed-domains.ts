import type { Id } from '@zukumi/model';
import { sql, type RawBuilder } from 'kysely';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';

/** An address without a domain, or none at all, is in no list. */
export function isInDomains(
  address: RawBuilder<unknown>,
  domains: RawBuilder<unknown>,
): RawBuilder<boolean> {
  return sql<boolean>`coalesce(lower(split_part(${address}, '@', -1)) = any(${domains}), false)`;
}

/** Whether the organization in the query allows an address. Without a list it allows everybody. */
export function isAllowed(address: RawBuilder<unknown>): RawBuilder<boolean> {
  const domains = sql.ref('organization.allowed_domains');
  return sql<boolean>`(cardinality(${domains}) = 0 or ${isInDomains(address, domains)})`;
}

/** For everything that gives an account access it did not have, also by lifting a ban. */
export async function requireAllowedDomain(database: Database, account: Id): Promise<void> {
  const found = await database
    .selectFrom('account')
    .innerJoin('organization', 'organization.id', 'account.organization_id')
    .select(isAllowed(sql.ref('account.email')).as('isAllowed'))
    .where('account.id', '=', account)
    .executeTakeFirst();
  if (found?.isAllowed === false) throw new ProblemException('domain_not_allowed');
}

/** The answer depends on the domain alone, so it does not tell whether there is such an account. */
export async function requireAllowedAddress(
  database: Database,
  board: Id,
  address: string,
): Promise<void> {
  const found = await database
    .selectFrom('board')
    .innerJoin('organization', 'organization.id', 'board.organization_id')
    .select(isAllowed(sql`${address}::text`).as('isAllowed'))
    .where('board.id', '=', board)
    .executeTakeFirst();
  if (found?.isAllowed === false) throw new ProblemException('domain_not_allowed');
}

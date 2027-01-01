import type { Id, Role } from '@zukumi/model';
import {
  accountsOutsideSchema,
  accountPageSchema,
  auditPageSchema,
  belongingsSchema,
  completeOrganizationSchema,
  longestLinkDays,
  orderedDeletionSchema,
  organizationUsageSchema,
  type AccountRow,
  type AuditEvent,
  type Belongings,
  type Handover,
  type DeletionOrder,
  type OrderedDeletion,
  type Organization,
  type OrganizationPatch,
  type OrganizationUsage,
  type Page,
  type RecordedAction,
} from '@zukumi/model/service';
import { command, request, requestFile } from '../api/request';
import { collect, withCursor } from '../api/routes';

const base = '/api/organization';
/** Tells the server that this tab understands every validity of links and all settings. */
const withAllSettings = `${base}?linkDays=${String(longestLinkDays)}&pointers=1`;
const pathOf = (account: Id) => `${base}/accounts/${account}`;

export function loadOrganization(): Promise<Organization> {
  return request(completeOrganizationSchema, withAllSettings);
}

export function changeOrganization(
  body: OrganizationPatch,
  version: number,
): Promise<Organization> {
  const headers = { 'if-match': `"${String(version)}"` };
  return request(completeOrganizationSchema, withAllSettings, { method: 'PATCH', body, headers });
}

/** Accounts that would keep their access with this list, but get nothing new. */
export async function countAccountsOutside(allowedDomains: string[]): Promise<number> {
  const check = { method: 'POST', body: { allowedDomains } } as const;
  return (await request(accountsOutsideSchema, `${base}/domains-check`, check)).accounts;
}

export function loadOrganizationUsage(): Promise<OrganizationUsage> {
  return request(organizationUsageSchema, `${base}/usage`);
}

export function loadAccounts(onPage?: (accounts: AccountRow[]) => void): Promise<AccountRow[]> {
  return collect(
    (cursor) => request(accountPageSchema, withCursor(`${base}/accounts`, cursor)),
    onPage,
  );
}

export function changeRole(account: Id, role: Role): Promise<void> {
  return command(pathOf(account), { method: 'PATCH', body: { role }, outlivesPage: true });
}

export function blockAccount(account: Id): Promise<void> {
  return command(`${pathOf(account)}/block`, { method: 'PUT' });
}

export function unblockAccount(account: Id): Promise<void> {
  return command(`${pathOf(account)}/block`, { method: 'DELETE' });
}

export function orderDeletion(account: Id, body: DeletionOrder): Promise<OrderedDeletion> {
  return request(orderedDeletionSchema, `${pathOf(account)}/deletion`, { method: 'POST', body });
}

export function cancelDeletion(account: Id): Promise<void> {
  return command(`${pathOf(account)}/deletion`, { method: 'DELETE' });
}

export function loadBelongings(account: Id): Promise<Belongings> {
  return request(belongingsSchema, `${pathOf(account)}/belongings`);
}

/** Only for a blocked account. Asking twice does no harm. */
export function revokeLinks(account: Id): Promise<void> {
  return command(`${pathOf(account)}/links`, { method: 'DELETE' });
}

export function handOver(account: Id, body: Handover): Promise<void> {
  return command(`${pathOf(account)}/handover`, { method: 'POST', body });
}

/** Collecting everything about a person takes longer than other requests. */
const longestExportMs = 60_000;

export function loadPersonalData(account: Id): Promise<Blob> {
  return requestFile(`${pathOf(account)}/data`, AbortSignal.timeout(longestExportMs));
}

export interface AuditFilter {
  readonly action: RecordedAction | null;
  readonly actor: Id | null;
}

export function loadAudit(
  { action, actor }: AuditFilter,
  cursor: string | null,
): Promise<Page<AuditEvent>> {
  const query = new URLSearchParams({
    ...(action !== null && { action }),
    ...(actor !== null && { actor }),
    ...(cursor !== null && { cursor }),
  });
  return request(auditPageSchema, `${base}/audit?${query.toString()}`);
}

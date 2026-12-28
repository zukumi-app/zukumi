import type { Id, PersonRole, Role } from '@zukumi/model';
import type { AccountRow } from '@zukumi/model/service';

export interface Administrator {
  readonly id: Id;
  readonly role: PersonRole;
}

export function mayAdminister(role: PersonRole | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

/** Why somebody cannot change an account, `null` if they can. The server decides the same way. */
export function lockedBecause(
  { id, role }: Administrator,
  account: Pick<AccountRow, 'person' | 'role'>,
): 'own' | 'owner' | null {
  if (account.person.id === id) return 'own';
  return account.role === 'owner' && role !== 'owner' ? 'owner' : null;
}

/** Only owners make others owners. */
export function rolesToGive(role: PersonRole): readonly Role[] {
  return role === 'owner' ? ['owner', 'admin', 'member', 'guest'] : ['admin', 'member', 'guest'];
}

import type { PersonRole, Role } from '@zukumi/model';
import { isProvidedChange, type AccountRow } from '@zukumi/model/service';

/** Only owners make others owners. The present role is always there, also if nobody here may give it. */
export function rolesToGive(
  own: PersonRole,
  { role: present, hasProvidedAdmins }: Pick<AccountRow, 'role' | 'hasProvidedAdmins'>,
): readonly Role[] {
  const roles: readonly Role[] =
    own === 'owner' ? ['owner', 'admin', 'member', 'guest'] : ['admin', 'member', 'guest'];
  if (!hasProvidedAdmins) return roles;
  return roles.filter((role) => role === present || !isProvidedChange(present, role));
}

import type { PersonRole } from '@zukumi/model';

export function isAdministrator(role: PersonRole): boolean {
  return role === 'owner' || role === 'admin';
}

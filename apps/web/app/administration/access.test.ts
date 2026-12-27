import type { PersonRole, Role } from '@zukumi/model';
import { expect, it } from 'vitest';
import { lockedBecause, mayAdminister, rolesToGive } from './access';

const account = (id: string, role: Role) =>
  ({ person: { id, name: 'Jonas', color: 'copper', label: null }, role }) as const;

it.each<[PersonRole, boolean]>([
  ['owner', true],
  ['admin', true],
  ['member', false],
  ['guest', false],
  ['link_guest', false],
])('VWC-01 AK4: with the role %s should open the administration: %s', (role, expected) => {
  expect(mayAdminister(role)).toBe(expected);
});

it('VWC-03 AK3: with an admin should lock the accounts of owners', () => {
  expect(lockedBecause({ id: '1', role: 'admin' }, account('2', 'owner'))).toBe('owner');
});

it('VWC-03 AK3: with an owner should leave the account of another owner open', () => {
  expect(lockedBecause({ id: '1', role: 'owner' }, account('2', 'owner'))).toBeNull();
});

it('VWC-03 AK3: with the own account should lock it, whatever the role', () => {
  expect(lockedBecause({ id: '1', role: 'owner' }, account('1', 'owner'))).toBe('own');
});

it('VWC-03 AK3: with an admin should not offer the role of an owner', () => {
  expect(rolesToGive('admin')).not.toContain('owner');
});

it('VWC-03 AK3: with an owner should offer every role, also that of another owner', () => {
  expect(rolesToGive('owner')).toEqual(['owner', 'admin', 'member', 'guest']);
});

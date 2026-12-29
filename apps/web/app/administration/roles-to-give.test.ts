import type { Role } from '@zukumi/model';
import { expect, it } from 'vitest';
import { rolesToGive } from './roles-to-give';

const member = { role: 'member', hasProvidedAdmins: false } as const;

it('VWC-03 AK3: with an admin should not offer the role of an owner', () => {
  expect(rolesToGive('admin', member)).not.toContain('owner');
});

it('VWC-03 AK3: with an owner should offer every role, also that of another owner', () => {
  expect(rolesToGive('owner', member)).toEqual(['owner', 'admin', 'member', 'guest']);
});

it.each<[Role, readonly Role[]]>([
  ['member', ['owner', 'member', 'guest']],
  ['guest', ['owner', 'member', 'guest']],
  ['admin', ['owner', 'admin']],
  ['owner', ['owner', 'member', 'guest']],
])(
  'VWC-08 AK1: with administrators named by the provider and the role %s should offer only %s',
  (role, expected) => {
    expect(rolesToGive('owner', { role, hasProvidedAdmins: true })).toEqual(expected);
  },
);

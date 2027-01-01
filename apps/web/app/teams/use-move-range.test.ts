import type { Me, Place, Team } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { useMoveRange } from './use-move-range';
import { useStanding } from './use-standing';
import { meOf, signedIn, teamOf } from '../session/test-support';

const teams = await vi.hoisted(async () => {
  const { shallowRef: refTo } = await import('vue');
  return refTo<readonly Team[]>([]);
});
vi.mock(import('~/session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});
vi.mock(import('./use-teams'), async (original) => ({
  ...(await original()),
  knownTeams: teams,
}));

const team = { id: 'club', name: 'Club', color: 'berry', sign: 'leaf' } as const;
const inTeam: Place = { type: 'team', team, project: null };

function signIn(role: Me['role']): void {
  signedIn.value = meOf({ role });
}

beforeEach(() => {
  signIn('member');
  teams.value = [];
});

it.each<[Team['role'], ReturnType<ReturnType<typeof useMoveRange>>]>([
  ['owner', 'everywhere'],
  ['admin', 'everywhere'],
  ['member', 'projects'],
  ['guest', 'projects'],
])(
  'ZUG-08 AK4: with the role %s in the team of the board should offer to move it %s',
  (role, expected) => {
    teams.value = [teamOf({ id: 'other', role: 'guest' }), teamOf({ role })];

    expect(useMoveRange()({ place: inTeam, right: 'full' })).toBe(expected);
  },
);

it('ZUG-08 AK4: with an administrator of the organisation outside the team should not offer to take the board out', () => {
  signIn('admin');

  expect(useMoveRange()({ place: inTeam, right: 'full' })).toBe('projects');
});

it('ZUG-08 AK4: with the own personal board should offer to move it everywhere', () => {
  const owner = { id: 'mira', name: 'Mira', color: 'ocean', label: null } as const;

  const range = useMoveRange()({ place: { type: 'personal', owner }, right: 'full' });

  expect(range).toBe('everywhere');
});

it.each([
  ['member', false],
  ['admin', true],
] as const)(
  'ZUG-07: with the role %s in the organisation and none in the team should answer %s to managing it',
  (role, expected) => {
    signIn(role);

    expect(useStanding()({ role: null }).mayManage).toBe(expected);
  },
);

it('ZUG-07: with nobody signed in should allow nothing in a team', () => {
  signedIn.value = null;

  expect(useStanding()({ role: null })).toEqual({
    mayWork: false,
    mayAddBoards: false,
    mayManage: false,
    mayDecide: false,
    seesInside: false,
  });
});

import type { Me, Place, Team } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { useMoveRange } from './use-move-range';
import { useStanding } from './use-standing';
import type * as useTeams from './use-teams';

interface State {
  readonly me: { value: { person: { id: string }; role: string } | null };
  readonly teams: { value: { id: string; role: string | null }[] };
}
const state = vi.hoisted((): State => ({ me: { value: null }, teams: { value: [] } }));
vi.mock('~/session/session', () => ({ currentMe: state.me }));
vi.mock('./use-teams', async (original) => ({
  ...(await original<typeof useTeams>()),
  knownTeams: state.teams,
}));

const team = { id: 'club', name: 'Club', color: 'berry', sign: 'leaf' } as const;
const inTeam: Place = { type: 'team', team, project: null };

function signIn(role: Me['role']): void {
  state.me.value = { person: { id: 'mira' }, role };
}

beforeEach(() => {
  signIn('member');
  state.teams.value = [];
});

it.each<[Team['role'], ReturnType<ReturnType<typeof useMoveRange>>]>([
  ['owner', 'everywhere'],
  ['admin', 'everywhere'],
  ['member', 'projects'],
  ['guest', 'projects'],
])(
  'ZUG-08 AK4: with the role %s in the team of the board should offer to move it %s',
  (role, expected) => {
    state.teams.value = [
      { id: 'other', role: 'guest' },
      { id: 'club', role },
    ];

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
  state.me.value = null;

  expect(useStanding()({ role: null })).toEqual({
    mayWork: false,
    mayManage: false,
    mayDecide: false,
    seesInside: false,
  });
});

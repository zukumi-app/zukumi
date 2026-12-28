import type { Place, Team } from '@zukumi/model/service';
import { shallowRef } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';
import { useNewBoardBeside } from './use-new-board-beside';

const mocked = vi.hoisted(() => {
  const teams: { value: Pick<Team, 'id' | 'role'>[] } = { value: [] };
  return { create: vi.fn(), refreshTeams: vi.fn(), showNotice: vi.fn(), teams };
});
vi.mock('~/overview/use-new-board', () => ({ useNewBoard: () => ({ create: mocked.create }) }));
vi.mock(import('~/notice/notices'), () => ({ showNotice: mocked.showNotice }));
vi.mock('~/teams/use-standing', () => ({
  useStanding: () => (team: Pick<Team, 'role'>) => ({ mayWork: team.role !== 'guest' }),
}));
vi.mock('~/teams/use-teams', () => ({
  knownTeams: mocked.teams,
  refreshTeams: mocked.refreshTeams,
}));

const inTeam = {
  type: 'team',
  team: { id: 'club', name: 'Club', color: 'berry', sign: 'leaf' },
  project: { id: 'spring', name: 'Spring' },
} as const satisfies Place;

beforeEach(() => {
  vi.resetAllMocks();
  mocked.teams.value = [];
  mocked.refreshTeams.mockResolvedValue(undefined);
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('useProblemText', () => () => 'problem');
  return () => {
    vi.unstubAllGlobals();
  };
});

it('BRD-02 AK2: with a board of the own team open should create the new one in its project', async () => {
  mocked.teams.value = [{ id: 'club', role: 'member' }];

  await useNewBoardBeside()(inTeam);

  expect(mocked.create).toHaveBeenCalledExactlyOnceWith({
    type: 'team',
    team: 'club',
    project: 'spring',
  });
});

it.each([
  ['somebody who is no member', []],
  ['a guest of the team', [{ id: 'club', role: 'guest' as const }]],
])('BRD-02 AK2: with %s should create a personal board', async (_case, teams) => {
  mocked.teams.value = teams;

  await useNewBoardBeside()(inTeam);

  expect(mocked.create).toHaveBeenCalledExactlyOnceWith(undefined);
});

it('BRD-02 AK2: with the teams out of reach should say why and create nothing', async () => {
  mocked.refreshTeams.mockRejectedValue(new Error('offline'));

  await useNewBoardBeside()(inTeam);

  expect(mocked.showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'problem' });
  expect(mocked.create).not.toHaveBeenCalled();
});

it('BRD-02 AK2: with a personal board open should create a personal one without asking for the teams', async () => {
  const owner = { id: 'mira', name: 'Mira', color: 'ocean', label: null } as const;

  await useNewBoardBeside()({ type: 'personal', owner });

  expect(mocked.create).toHaveBeenCalledExactlyOnceWith();
  expect(mocked.refreshTeams).not.toHaveBeenCalled();
});

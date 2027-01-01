import type { Place, Team } from '@zukumi/model/service';
import { shallowRef } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';
import type { showNotice } from '../notice/notices';
import type { useNewBoard } from '../overview/use-new-board';
import { teamOf } from '../session/test-support';
import type { refreshTeams } from '../teams/use-teams';
import { useNewBoardBeside } from './use-new-board-beside';

const mocked = vi.hoisted(() => ({
  create: vi.fn<ReturnType<typeof useNewBoard>['create']>(),
  refreshTeams: vi.fn<typeof refreshTeams>(),
  showNotice: vi.fn<typeof showNotice>(),
}));
const teams = await vi.hoisted(async () => {
  const { shallowRef: refTo } = await import('vue');
  return refTo<readonly Team[]>([]);
});
vi.mock(import('~/overview/use-new-board'), async () => {
  const { shallowRef: refTo } = await import('vue');
  return { useNewBoard: () => ({ isCreating: refTo(false), create: mocked.create }) };
});
vi.mock(import('~/notice/notices'), () => ({ showNotice: mocked.showNotice }));
vi.mock(import('~/teams/use-standing'), () => ({
  useStanding:
    () =>
    ({ role }) => ({
      mayWork: true,
      mayAddBoards: role !== 'guest',
      mayManage: false,
      mayDecide: false,
      seesInside: true,
    }),
}));
vi.mock(import('~/teams/use-teams'), () => ({
  knownTeams: teams,
  refreshTeams: mocked.refreshTeams,
}));

const inTeam = {
  type: 'team',
  team: { id: 'club', name: 'Club', color: 'berry', sign: 'leaf' },
  project: { id: 'spring', name: 'Spring' },
} as const satisfies Place;

beforeEach(() => {
  vi.resetAllMocks();
  teams.value = [];
  mocked.refreshTeams.mockResolvedValue(undefined);
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('useProblemText', () => () => 'problem');
  return () => {
    vi.unstubAllGlobals();
  };
});

it('BRD-02 AK2: with a board of the own team open should create the new one in its project', async () => {
  teams.value = [teamOf()];

  await useNewBoardBeside()(inTeam);

  expect(mocked.create).toHaveBeenCalledExactlyOnceWith({
    type: 'team',
    team: 'club',
    project: 'spring',
  });
});

it.each([
  ['somebody who is no member', []],
  ['a guest of the team', [teamOf({ role: 'guest' })]],
])('BRD-02 AK2: with %s should create a personal board', async (_case, known) => {
  teams.value = known;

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

import type { Team } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { loadTeams } from './routes';
import {
  byProjectName,
  dropTeam,
  keepTeam,
  knownTeams,
  refreshTeams,
  standingIn,
} from './use-teams';

vi.mock('./routes');

function team(id: string, name = id): Team {
  return { id, name, color: 'berry', sign: 'leaf', role: 'owner' };
}

beforeEach(async () => {
  vi.mocked(loadTeams).mockResolvedValue([team('1'), team('2')]);
  await refreshTeams();
});

it('ZUG-07 AK1: with a new team should show it at once', () => {
  keepTeam(team('3'));

  expect(knownTeams.value.map(({ id }) => id)).toEqual(['1', '2', '3']);
});

it('ZUG-07 AK2: with a changed team should show the new name only', () => {
  keepTeam(team('1', 'Renamed'));

  expect(knownTeams.value).toEqual([team('2'), team('1', 'Renamed')]);
});

it('ZUG-07 AK4: with a team left should no longer show it', () => {
  dropTeam('1');

  expect(knownTeams.value).toEqual([team('2')]);
});

it.each([
  ['owner', 'member', { mayWork: true, mayManage: true, mayDecide: true, seesInside: true }],
  ['admin', 'member', { mayWork: true, mayManage: true, mayDecide: false, seesInside: true }],
  ['member', 'member', { mayWork: true, mayManage: false, mayDecide: false, seesInside: true }],
  ['guest', 'member', { mayWork: false, mayManage: false, mayDecide: false, seesInside: true }],
  ['guest', 'guest', { mayWork: false, mayManage: false, mayDecide: false, seesInside: false }],
  ['member', 'admin', { mayWork: true, mayManage: true, mayDecide: true, seesInside: true }],
  [null, 'owner', { mayWork: true, mayManage: true, mayDecide: true, seesInside: true }],
] as const)(
  'ZUG-07: with the role %s in the team and %s in the organisation should know what is allowed',
  (role, ownRole, expected) => {
    expect(standingIn({ role }, ownRole)).toEqual(expected);
  },
);

it('SPR-05 AK2: with numbers in project names should sort them as numbers', () => {
  const projects = ['Phase 10', 'Phase 2'].map((name) => ({ id: name, name }));

  expect(projects.toSorted(byProjectName('en')).map(({ name }) => name)).toEqual([
    'Phase 2',
    'Phase 10',
  ]);
});

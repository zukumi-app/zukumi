import type { PersonRef } from '@zukumi/model/service';
import { afterEach, expect, it, vi } from 'vitest';
import {
  changeTeam,
  createProject,
  createTeam,
  deleteProject,
  deleteTeam,
  loadLeaving,
  loadMembers,
  loadProjectAccess,
  loadProjects,
  loadTeam,
  loadTeams,
  moveBoard,
  previewPlace,
  putLogo,
  previewPlaces,
  removeMember,
  renameProject,
  setMember,
  setProjectAccess,
} from './routes';

const teamId = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const projectId = '5b1d7c02-2f64-4c1a-8f0e-7a9b3c5d1e22';
const boardId = '7c2e8d13-3a75-4d2b-9a1f-8b0c4d6e2f33';
const personId = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';

const mira: PersonRef = { id: personId, name: 'Mira', color: 'ocean', label: null };
const look = { name: 'Tool library', color: 'berry', sign: 'key' } as const;
const team = { id: teamId, ...look, role: 'owner' } as const;
const project = { id: projectId, name: 'Spring fair' };
const place = { type: 'team', team: teamId, project: projectId } as const;

afterEach(() => {
  vi.unstubAllGlobals();
});

function answer(response: Response) {
  const fetched = vi.fn<typeof fetch>().mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetched);
  return fetched;
}

/** What the server gets to see of the only request. */
function sent(fetched: ReturnType<typeof answer>): unknown[] {
  expect(fetched).toHaveBeenCalledOnce();
  const [path, { method, body } = {}] = fetched.mock.calls[0] ?? [];
  return typeof body === 'string' ? [method, path, JSON.parse(body)] : [method, path];
}

it('ZUG-07 AK2: with teams to show should ask for them and unpack the list', async () => {
  const fetched = answer(Response.json({ teams: [team] }));

  const teams = await loadTeams();

  expect(teams).toEqual([team]);
  expect(sent(fetched)).toEqual(['GET', '/api/teams']);
});

it('ZUG-07 AK2: with a page of one team should ask for this team only', async () => {
  const fetched = answer(Response.json(team));

  const loaded = await loadTeam(teamId);

  expect(loaded).toEqual(team);
  expect(sent(fetched)).toEqual(['GET', `/api/teams/${teamId}`]);
});

it('ZUG-07 AK2: with a sign this version cannot draw should refuse the answer', async () => {
  answer(Response.json({ teams: [{ ...team, sign: 'rocket' }] }));

  await expect(loadTeams()).rejects.toMatchObject({ code: 'unexpected' });
});

it('ZUG-07 AK1: with a new team should send its look and answer with the role in it', async () => {
  const fetched = answer(Response.json(team));

  const created = await createTeam(look);

  expect(created).toEqual(team);
  expect(sent(fetched)).toEqual(['POST', '/api/teams', look]);
});

it('ZUG-07 AK2: with another sign should send nothing but the sign', async () => {
  const changed = { ...team, sign: 'wave' };
  const fetched = answer(Response.json(changed));

  const saved = await changeTeam(teamId, { sign: 'wave' });

  expect(saved).toEqual(changed);
  expect(sent(fetched)).toEqual(['PATCH', `/api/teams/${teamId}`, { sign: 'wave' }]);
});

it('ZUG-07 AK6: with a new logo should send the picture as it is', async () => {
  const picture = new Blob(['picture'], { type: 'image/webp' });
  const fetched = answer(Response.json({ ...team, logo: boardId }));

  const changed = await putLogo(teamId, picture);

  const [path, options] = fetched.mock.calls[0] ?? [];
  expect(changed.logo).toBe(boardId);
  expect(path).toBe(`/api/teams/${teamId}/logo`);
  expect(options).toMatchObject({
    method: 'PUT',
    body: picture,
    headers: { 'content-type': 'image/webp' },
  });
});

it('ZUG-07 AK2, ZUS-06 AK1: with an icon this version cannot draw should still accept the team', async () => {
  answer(Response.json({ teams: [{ ...team, icon: 'rocket' }] }));

  expect(await loadTeams()).toEqual([{ ...team, icon: 'rocket' }]);
});

it('ZUG-07 AK3: with members to show should name them with their roles', async () => {
  const members = [{ person: mira, role: 'owner' }];
  const fetched = answer(Response.json({ members }));

  const loaded = await loadMembers(teamId);

  expect(loaded).toEqual({ members, guests: [] });
  expect(sent(fetched)).toEqual(['GET', `/api/teams/${teamId}/members`]);
});

it('ZUG-07 AK3: with the last owner refused to go should pass the reason on', async () => {
  const requestId = '9e4a7b55-7a1f-4b64-8c4d-1d6b8e2f3ca1';
  const problem = { type: 'about:blank', status: 409, code: 'last_owner', requestId };
  answer(Response.json(problem, { status: 409 }));

  await expect(removeMember(teamId, personId)).rejects.toMatchObject({ code: 'last_owner' });
});

it('ZUG-07 AK4: with somebody about to leave should ask what they lose', async () => {
  const boards = [{ id: boardId, name: 'Tool wall', right: 'edit' }];
  const leaving = { boards, projects: [], staying: [] };
  const fetched = answer(Response.json(leaving));

  const loaded = await loadLeaving(teamId, personId);

  expect(loaded).toEqual(leaving);
  expect(sent(fetched)).toEqual(['GET', `/api/teams/${teamId}/members/${personId}/leaving`]);
});

it('ZUG-08: with projects to show should unpack the list of the team', async () => {
  const fetched = answer(Response.json({ projects: [project] }));

  const projects = await loadProjects(teamId);

  expect(projects).toEqual([project]);
  expect(sent(fetched)).toEqual(['GET', `/api/teams/${teamId}/projects`]);
});

it('ZUG-08: with a new project should create it in the team', async () => {
  const fetched = answer(Response.json(project));

  const created = await createProject(teamId, 'Spring fair');

  expect(created).toEqual(project);
  expect(sent(fetched)).toEqual(['POST', `/api/teams/${teamId}/projects`, { name: 'Spring fair' }]);
});

it('ZUG-08: with another name should rename the project itself', async () => {
  const renamed = { ...project, name: 'Summer fair' };
  const fetched = answer(Response.json(renamed));

  const saved = await renameProject(projectId, 'Summer fair');

  expect(saved).toEqual(renamed);
  expect(sent(fetched)).toEqual(['PATCH', `/api/projects/${projectId}`, { name: 'Summer fair' }]);
});

it('ZUG-10: with a project with rights of its own should unpack the entries', async () => {
  const entries = [{ person: mira, right: 'view' }];
  const fetched = answer(Response.json({ entries }));

  const loaded = await loadProjectAccess(projectId);

  expect(loaded).toEqual(entries);
  expect(sent(fetched)).toEqual(['GET', `/api/projects/${projectId}/access`]);
});

const memberPath = `/api/teams/${teamId}/members/${personId}`;
const accessPath = `/api/projects/${projectId}/access/${personId}`;

it.each([
  {
    id: 'ZUG-07 AK3',
    wish: 'another role',
    act: () => setMember(teamId, personId, 'admin'),
    expected: ['PUT', memberPath, { role: 'admin' }],
  },
  {
    id: 'ZUG-07 AK4',
    wish: 'a member to remove',
    act: () => removeMember(teamId, personId),
    expected: ['DELETE', memberPath],
  },
  {
    id: 'ZUG-07',
    wish: 'a team to delete',
    act: () => deleteTeam(teamId),
    expected: ['DELETE', `/api/teams/${teamId}`],
  },
  {
    id: 'ZUG-08 AK2',
    wish: 'a project to delete',
    act: () => deleteProject(projectId),
    expected: ['DELETE', `/api/projects/${projectId}`],
  },
  {
    id: 'ZUG-10',
    wish: 'a right in a project',
    act: () => setProjectAccess(projectId, personId, 'none', { before: 'no_entry' }),
    expected: ['PUT', `${accessPath}?before=no_entry`, { right: 'none' }],
  },
  {
    id: 'ZUG-10',
    wish: 'the usual right of the team again',
    act: () => setProjectAccess(projectId, personId, null, { before: 'edit' }),
    expected: ['DELETE', `${accessPath}?before=edit`],
  },
])('$id: with $wish should send exactly that', async ({ act, expected }) => {
  const fetched = answer(new Response(null, { status: 204 }));

  await act();

  expect(sent(fetched)).toEqual(expected);
});

it.each([
  ['a role in a team', () => setMember(teamId, personId, 'guest')],
  ['a right in a project', () => setProjectAccess(projectId, personId, 'view', { before: 'edit' })],
  ['the usual right again', () => setProjectAccess(projectId, personId, null, { before: 'edit' })],
])(
  'ZUG-10: with %s changed just before the page closes should still arrive',
  async (_wish, act) => {
    const fetched = answer(new Response(null, { status: 204 }));

    await act();

    expect(fetched.mock.lastCall?.[1]).toMatchObject({ keepalive: true });
  },
);

it('BRD-04 AK2: with a move to consider should ask who gains and loses access without moving', async () => {
  const preview = { memberDefault: 'edit', gain: [mira], lose: [], gainCount: 1, loseCount: 0 };
  const fetched = answer(Response.json(preview));

  const loaded = await previewPlace(boardId, place);

  expect(loaded).toEqual(preview);
  expect(sent(fetched)).toEqual(['POST', `/api/boards/${boardId}/place/preview`, place]);
});

it('BRD-04 AK3: with several boards to consider should ask for all of them at once', async () => {
  const fetched = answer(Response.json({ previews: [{ board: boardId, preview: null }] }));

  const previews = await previewPlaces([boardId], place);

  expect(previews).toEqual([{ board: boardId, preview: null }]);
  expect(sent(fetched)).toEqual([
    'POST',
    '/api/boards/place/preview',
    { boards: [boardId], place },
  ]);
});

it('ZUG-08 AK4: with no access where the board is now should still take the move as done', async () => {
  answer(new Response(null, { status: 204 }));

  const details = await moveBoard(boardId, place);

  expect(details).toBeUndefined();
});

it('ZUG-08 AK4: with an answer to a move that cannot be read should not take it as done', async () => {
  answer(new Response('<html>'));

  await expect(moveBoard(boardId, place)).rejects.toThrow('unexpected');
});

it('ZUG-08 AK5: with another default for members chosen should send it with the move', async () => {
  const change = { ...place, memberDefault: 'view' } as const;
  const moved = {
    id: boardId,
    name: 'Tool wall',
    language: 'en',
    place: { type: 'team', team: { id: teamId, ...look }, project },
    needsReason: false,
    isVisit: false,
    isFavorite: false,
    allowsAssigning: false,
    recordsChanges: false,
    right: 'full',
    version: 4,
    view: null,
    authorDisplay: 'on_hover',
    exportRight: 'view',
    startView: null,
  };
  const fetched = answer(Response.json(moved));

  const details = await moveBoard(boardId, change);

  expect(details).toEqual(moved);
  expect(sent(fetched)).toEqual(['PUT', `/api/boards/${boardId}/place`, change]);
});

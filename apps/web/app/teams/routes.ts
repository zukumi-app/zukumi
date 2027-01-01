import type { Id, Right, TeamRole } from '@zukumi/model';
import {
  boardDetailsSchema,
  placePreviewSchema,
  placePreviewsSchema,
  projectAccessSchema,
  projectSchema,
  projectsSchema,
  teamLeavingSchema,
  teamMembersSchema,
  teamSchema,
  teamsSchema,
  type BoardDetails,
  type EntrySeen,
  type PlaceChange,
  type PlacePreview,
  type PlacePreviews,
  type Project,
  type ProjectAccess,
  type Team,
  type TeamCreate,
  type TeamLeaving,
  type TeamMembers,
  type TeamPatch,
} from '@zukumi/model/service';
import { checked, command, request, send } from '../api/request';

export async function loadTeams(): Promise<Team[]> {
  return (await request(teamsSchema, '/api/teams')).teams;
}

export function loadTeam(team: Id): Promise<Team> {
  return request(teamSchema, `/api/teams/${team}`);
}

export function createTeam(body: TeamCreate): Promise<Team> {
  return request(teamSchema, '/api/teams', { method: 'POST', body });
}

export function changeTeam(team: Id, body: TeamPatch): Promise<Team> {
  return request(teamSchema, `/api/teams/${team}`, { method: 'PATCH', body });
}

/** How long a slow line may take to send a picture. */
const longestUploadMs = 120_000;

export function putLogo(team: Id, picture: Blob): Promise<Team> {
  return request(teamSchema, `/api/teams/${team}/logo`, {
    method: 'PUT',
    body: picture,
    signal: AbortSignal.timeout(longestUploadMs),
  });
}

export function removeLogo(team: Id): Promise<Team> {
  return request(teamSchema, `/api/teams/${team}/logo`, { method: 'DELETE' });
}

export function deleteTeam(team: Id): Promise<void> {
  return command(`/api/teams/${team}`, { method: 'DELETE' });
}

export function loadMembers(team: Id): Promise<TeamMembers> {
  return request(teamMembersSchema, `/api/teams/${team}/members`);
}

export function setMember(team: Id, person: Id, role: TeamRole): Promise<void> {
  const path = `/api/teams/${team}/members/${person}`;
  return command(path, { method: 'PUT', body: { role }, outlivesPage: true });
}

export function removeMember(team: Id, person: Id): Promise<void> {
  return command(`/api/teams/${team}/members/${person}`, { method: 'DELETE' });
}

/** What the person loses besides the membership. */
export function loadLeaving(team: Id, person: Id): Promise<TeamLeaving> {
  return request(teamLeavingSchema, `/api/teams/${team}/members/${person}/leaving`);
}

export async function loadProjects(team: Id): Promise<Project[]> {
  return (await request(projectsSchema, `/api/teams/${team}/projects`)).projects;
}

export function createProject(team: Id, name: string): Promise<Project> {
  return request(projectSchema, `/api/teams/${team}/projects`, { method: 'POST', body: { name } });
}

export function renameProject(project: Id, name: string): Promise<Project> {
  return request(projectSchema, `/api/projects/${project}`, { method: 'PATCH', body: { name } });
}

export function deleteProject(project: Id): Promise<void> {
  return command(`/api/projects/${project}`, { method: 'DELETE' });
}

export async function loadProjectAccess(project: Id): Promise<ProjectAccess['entries']> {
  return (await request(projectAccessSchema, `/api/projects/${project}/access`)).entries;
}

/** `null` takes the entry away, so that the usual access of the team applies again. */
export function setProjectAccess(
  project: Id,
  person: Id,
  right: Right | null,
  seen: Required<EntrySeen>,
): Promise<void> {
  const search = new URLSearchParams(seen).toString();
  const path = `/api/projects/${project}/access/${person}?${search}`;
  return right === null
    ? command(path, { method: 'DELETE', outlivesPage: true })
    : command(path, { method: 'PUT', body: { right }, outlivesPage: true });
}

export function previewPlace(board: Id, body: PlaceChange): Promise<PlacePreview> {
  return request(placePreviewSchema, `/api/boards/${board}/place/preview`, {
    method: 'POST',
    body,
  });
}

/** The same for several boards, `null` for those the person may not take there. */
export async function previewPlaces(
  boards: readonly Id[],
  place: PlaceChange,
): Promise<PlacePreviews['previews']> {
  const body = { boards, place };
  const path = '/api/boards/place/preview';
  return (await request(placePreviewsSchema, path, { method: 'POST', body })).previews;
}

/** Answers without details if the person has no access any more where the board is now. */
export async function moveBoard(board: Id, body: PlaceChange): Promise<BoardDetails | undefined> {
  const response = await send(`/api/boards/${board}/place`, { method: 'PUT', body });
  return response.status === 204 ? undefined : checked(boardDetailsSchema, response);
}

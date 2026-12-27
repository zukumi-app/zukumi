import {
  boardDetailsSchema,
  placePreviewSchema,
  projectAccessSchema,
  projectSchema,
  projectsSchema,
  teamLeavingSchema,
  teamMembersSchema,
  teamSchema,
  teamsSchema,
  type BoardDetails,
  type Id,
  type PlaceChange,
  type PlacePreview,
  type Project,
  type ProjectAccess,
  type Right,
  type Team,
  type TeamCreate,
  type TeamLeaving,
  type TeamMembers,
  type TeamPatch,
  type TeamRole,
} from '@zukumi/model';
import { command, request } from '../api/request';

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

export function deleteTeam(team: Id): Promise<void> {
  return command(`/api/teams/${team}`, { method: 'DELETE' });
}

export async function loadMembers(team: Id): Promise<TeamMembers['members']> {
  return (await request(teamMembersSchema, `/api/teams/${team}/members`)).members;
}

export function setMember(team: Id, person: Id, role: TeamRole): Promise<void> {
  return command(`/api/teams/${team}/members/${person}`, { method: 'PUT', body: { role } });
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
export function setProjectAccess(project: Id, person: Id, right: Right | null): Promise<void> {
  const path = `/api/projects/${project}/access/${person}`;
  return right === null
    ? command(path, { method: 'DELETE' })
    : command(path, { method: 'PUT', body: { right } });
}

export function previewPlace(board: Id, body: PlaceChange): Promise<PlacePreview> {
  return request(placePreviewSchema, `/api/boards/${board}/place/preview`, {
    method: 'POST',
    body,
  });
}

export function moveBoard(board: Id, body: PlaceChange): Promise<BoardDetails> {
  return request(boardDetailsSchema, `/api/boards/${board}/place`, { method: 'PUT', body });
}

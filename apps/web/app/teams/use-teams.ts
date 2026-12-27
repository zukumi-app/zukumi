import type { Id, PersonRole, Project, Team } from '@zukumi/model';
import { shallowRef, type ShallowRef } from 'vue';
import { mayAdminister } from '../administration/access';
import { loadTeams } from './routes';

const known = shallowRef<readonly Team[]>([]);

/** Teams of the person, the same on every page. */
export const knownTeams: Readonly<ShallowRef<readonly Team[]>> = known;

export async function refreshTeams(): Promise<void> {
  known.value = await loadTeams();
}

/** Shows a new or changed team before the list has been loaded again. */
export function keepTeam(team: Team): void {
  known.value = [...known.value.filter(({ id }) => id !== team.id), team];
}

export function dropTeam(team: Id): void {
  known.value = known.value.filter(({ id }) => id !== team);
}

export interface Standing {
  /** Adds boards and projects. Guests of a team work on single boards. */
  readonly mayWork: boolean;
  readonly mayManage: boolean;
  /** Decides about owners. */
  readonly mayDecide: boolean;
  /** Members and projects. */
  readonly seesInside: boolean;
}

/** What somebody may do in a team, by the role there and the one in the organisation. */
export function standingIn({ role }: Pick<Team, 'role'>, ownRole: PersonRole): Standing {
  const isAdministrator = mayAdminister(ownRole);
  return {
    mayWork: isAdministrator || (role !== null && role !== 'guest'),
    mayManage: isAdministrator || role === 'owner' || role === 'admin',
    mayDecide: isAdministrator || role === 'owner',
    seesInside: ownRole !== 'guest',
  };
}

export function byProjectName(language: string): (a: Project, b: Project) => number {
  const { compare } = new Intl.Collator(language, { numeric: true });
  return (a, b) => compare(a.name, b.name);
}

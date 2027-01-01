import type { Id, PersonRole } from '@zukumi/model';
import type { Project, Team } from '@zukumi/model/service';
import { shallowRef, watch, type ShallowRef } from 'vue';
import { mayAdminister } from '../administration/access';
import { rememberPerson } from '../session/same-person';
import { currentMe } from '../session/session';
import { loadTeams } from './routes';

const known = shallowRef<readonly Team[]>([]);

/** Teams of the person, the same on every page. */
export const knownTeams: Readonly<ShallowRef<readonly Team[]>> = known;

const areLoaded = shallowRef(false);
/** Tells no teams from teams that have not arrived yet. */
export const areTeamsLoaded: Readonly<ShallowRef<boolean>> = areLoaded;

/** Names of teams are nobody else's business, also if the next person cannot load their own. */
watch(
  () => currentMe.value?.person.id,
  () => {
    known.value = [];
    areLoaded.value = false;
  },
  { flush: 'sync' },
);

export async function refreshTeams(): Promise<void> {
  const isSamePerson = rememberPerson();
  const teams = await loadTeams();
  if (!isSamePerson()) return;
  known.value = teams;
  areLoaded.value = true;
}

/** Shows a new or changed team before the list has been loaded again. */
export function keepTeam(team: Team): void {
  known.value = [...known.value.filter(({ id }) => id !== team.id), team];
}

export function dropTeam(team: Id): void {
  known.value = known.value.filter(({ id }) => id !== team);
}

export interface Standing {
  /** Adds projects. */
  readonly mayWork: boolean;
  /** Creates boards there and brings some along, which needs more than a guest of the team. */
  readonly mayAddBoards: boolean;
  readonly mayManage: boolean;
  /** Decides about owners. */
  readonly mayDecide: boolean;
  /** Members and projects. */
  readonly seesInside: boolean;
}

/** What somebody may do in a team, by the role there and the one in the organisation. */
export function standingIn({ role }: Pick<Team, 'role'>, ownRole: PersonRole): Standing {
  const isAdministrator = mayAdminister(ownRole);
  const worksThere = role !== null && role !== 'guest';
  return {
    mayWork: isAdministrator || worksThere,
    mayAddBoards: worksThere,
    mayManage: isAdministrator || role === 'owner' || role === 'admin',
    mayDecide: isAdministrator || role === 'owner',
    seesInside: ownRole !== 'guest',
  };
}

export function byProjectName(language: string): (a: Project, b: Project) => number {
  const { compare } = new Intl.Collator(language, { numeric: true });
  return (a, b) => compare(a.name, b.name);
}

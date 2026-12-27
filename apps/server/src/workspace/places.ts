import { isGuest, type Id, type PersonRole, type Place } from '@zukumi/model';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef } from '../identity/people.ts';

/**
 * Where boards are: with a person, or in a team and maybe in one of its projects. Guests, with an
 * account or without, do not learn which projects a team has.
 */
export async function placesOf(
  database: Database,
  boards: readonly Id[],
  reader: Id,
): Promise<Map<Id, Place>> {
  if (boards.length === 0) return new Map();
  const rows = await database
    .selectFrom('board')
    .leftJoin('account as owner', 'owner.id', 'board.owner_id')
    .leftJoin('team', 'team.id', 'board.team_id')
    .leftJoin('project', 'project.id', 'board.project_id')
    // Missing for guests without an account.
    .leftJoin('account as reader', (join) => join.on('reader.id', '=', reader))
    .select([
      'board.id as board',
      'owner.id as ownerId',
      'owner.display_name as ownerName',
      'owner.color as ownerColor',
      'team.id as teamId',
      'team.name as teamName',
      'team.color as teamColor',
      'team.sign as teamSign',
      'project.id as projectId',
      'project.name as projectName',
      'reader.role as readerRole',
    ])
    .where('board.id', 'in', boards)
    .execute();
  return new Map(rows.map((row) => [row.board, placeOf(row)]));
}

type Nullable<T> = { readonly [Key in keyof T]: T[Key] | null };
type PersonalPlace = Extract<Place, { type: 'personal' }>;
type TeamPlace = Extract<Place, { type: 'team' }>;

type PlaceRow = Nullable<{
  ownerId: Id;
  ownerName: string;
  ownerColor: PersonalPlace['owner']['color'];
  teamId: Id;
  teamName: string;
  teamColor: TeamPlace['team']['color'];
  teamSign: TeamPlace['team']['sign'];
  projectId: Id;
  projectName: string;
  readerRole: PersonRole;
}>;

function placeOf(row: PlaceRow): Place {
  const { ownerId, ownerName, ownerColor, teamId, teamName, teamColor, teamSign } = row;
  if (ownerId !== null && ownerName !== null && ownerColor !== null) {
    return {
      type: 'personal',
      owner: accountRef({ id: ownerId, name: ownerName, color: ownerColor }),
    };
  }
  if (teamId === null || teamName === null || teamColor === null || teamSign === null) {
    throw new Error('The board belongs to nobody');
  }
  const { projectId, projectName, readerRole } = row;
  const seesProjects = readerRole !== null && !isGuest(readerRole);
  return {
    type: 'team',
    team: { id: teamId, name: teamName, color: teamColor, sign: teamSign },
    project:
      seesProjects && projectId !== null && projectName !== null
        ? { id: projectId, name: projectName }
        : null,
  };
}

/** A board can be deleted between two queries. */
export function known(places: ReadonlyMap<Id, Place>, board: Id): Place {
  const place = places.get(board);
  if (place === undefined) throw new ProblemException('not_found');
  return place;
}

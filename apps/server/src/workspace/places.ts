import { isGuest, type Id, type PersonRole } from '@zukumi/model';
import type { Place } from '@zukumi/model/service';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef, shownPicture } from '../identity/people.ts';
import { chosenLook } from '../teams/team-look.ts';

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
    .leftJoin('team_logo as logo', 'logo.team_id', 'team.id')
    .leftJoin('project', 'project.id', 'board.project_id')
    // Missing for guests without an account.
    .leftJoin('account as reader', (join) => join.on('reader.id', '=', reader))
    .select([
      'board.id as board',
      'owner.id as ownerId',
      'owner.display_name as ownerName',
      'owner.color as ownerColor',
      shownPicture('owner.id').as('ownerPicture'),
      'team.id as teamId',
      'team.name as teamName',
      'team.color as teamColor',
      'team.sign as teamSign',
      'team.icon as teamIcon',
      'logo.id as teamLogo',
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
  ownerPicture: Id;
  teamColor: TeamPlace['team']['color'];
  teamSign: TeamPlace['team']['sign'];
  teamIcon: string;
  teamLogo: Id;
  projectId: Id;
  projectName: string;
  readerRole: PersonRole;
}>;

function placeOf(row: PlaceRow): Place {
  const { ownerId, ownerName, ownerColor, ownerPicture, teamId, teamName, teamColor, teamSign } =
    row;
  if (ownerId !== null && ownerName !== null && ownerColor !== null) {
    return {
      type: 'personal',
      owner: accountRef({ id: ownerId, name: ownerName, color: ownerColor, picture: ownerPicture }),
    };
  }
  if (teamId === null || teamName === null || teamColor === null || teamSign === null) {
    throw new Error('The board belongs to nobody');
  }
  return {
    type: 'team',
    team: {
      id: teamId,
      name: teamName,
      color: teamColor,
      sign: teamSign,
      ...chosenLook({ icon: row.teamIcon, logo: row.teamLogo }),
    },
    project: projectOf(row),
  };
}

/** Guests of the organization do not get to know the projects. */
function projectOf({ projectId, projectName, readerRole }: PlaceRow): TeamPlace['project'] {
  if (readerRole === null || isGuest(readerRole)) return null;
  return projectId === null || projectName === null ? null : { id: projectId, name: projectName };
}

/** A board can be deleted between two queries. */
export function known(places: ReadonlyMap<Id, Place>, board: Id): Place {
  const place = places.get(board);
  if (place === undefined) throw new ProblemException('not_found');
  return place;
}

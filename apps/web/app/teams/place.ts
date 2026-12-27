import type { BoardSummary, Id, Place, PlaceChoice } from '@zukumi/model';

/** Whether a board belongs to one person alone, and this is the one. */
export function isOwnPlace(place: Place, person: Id | undefined): boolean {
  return place.type === 'personal' && place.owner.id === person;
}

/**
 * Taking a board out of its place needs somebody who decides about this place. With full access to a
 * board of a team, it can still change its project.
 */
export type MoveRange = 'everywhere' | 'projects';

export function moveRange(
  { place, right }: Pick<BoardSummary, 'place' | 'right'>,
  { person, managesTeam }: { person: Id | undefined; managesTeam: boolean },
): MoveRange | null {
  if (right !== 'full') return null;
  if (place.type === 'personal') return isOwnPlace(place, person) ? 'everywhere' : null;
  return managesTeam ? 'everywhere' : 'projects';
}

export function choiceOf(place: Place): PlaceChoice {
  return place.type === 'personal'
    ? { type: 'personal' }
    : { type: 'team', team: place.team.id, project: place.project?.id ?? null };
}

/** Equal places have equal keys. */
export function placeKey(choice: PlaceChoice): string {
  if (choice.type === 'personal') return 'personal';
  return choice.project === null ? choice.team : `${choice.team}/${choice.project}`;
}

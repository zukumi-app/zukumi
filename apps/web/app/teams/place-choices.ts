import type { Id } from '@zukumi/model';
import type { BoardSummary, Place, PlaceChoice } from '@zukumi/model/service';
import { isOwnPlace, type MoveRange } from './place';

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

import type { BoardSummary, Place } from '@zukumi/model/service';
import { usePersonName } from '~/people/use-person-name';
import { currentMe } from '~/session/session';
import { isOwnPlace } from './place';

export interface PlaceTexts {
  /** Where a board belongs. */
  readonly place: (place: Place) => string;
  /** The same in the list, where the own boards also tell how many others can open them. */
  readonly listed: (board: Pick<BoardSummary, 'place' | 'sharedWith'>) => string;
  /** Who can give more access, as part of a sentence. */
  readonly contact: (place: Place) => string;
}

export function usePlaceText(): PlaceTexts {
  const text = useText();
  const personName = usePersonName();
  const isOwn = (place: Place) => isOwnPlace(place, currentMe.value?.person.id);
  const placeText = (place: Place) => {
    if (place.type === 'personal') {
      return isOwn(place)
        ? text('place.personal')
        : text('place.sharedBy', { name: personName(place.owner) });
    }
    const { team, project } = place;
    return project === null
      ? team.name
      : text('place.inProject', { team: team.name, project: project.name });
  };
  return {
    place: placeText,
    listed: ({ place, sharedWith = 0 }) =>
      sharedWith > 0 && isOwn(place)
        ? text('place.sharedWith', { count: sharedWith })
        : placeText(place),
    contact: (place) =>
      place.type === 'personal'
        ? personName(place.owner)
        : text('place.team', { team: place.team.name }),
  };
}

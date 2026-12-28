import type { Id } from '@zukumi/model';
import type { Place } from '@zukumi/model/service';

/** Whether a board belongs to one person alone, and this is the one. */
export function isOwnPlace(place: Place, person: Id | undefined): boolean {
  return place.type === 'personal' && place.owner.id === person;
}

/**
 * Taking a board out of its place needs somebody who decides about this place. With full access to a
 * board of a team, it can still change its project.
 */
export type MoveRange = 'everywhere' | 'projects';

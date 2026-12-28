import type { Id } from '@zukumi/model';
import type { PersonRef, WorkshopState } from '@zukumi/model/service';
import type { Powers } from './control';

/** How things stand for one person, and what they can do about it. */
export type Moderation =
  | { readonly who: 'nobody'; readonly offer: 'take' }
  | { readonly who: 'me'; readonly offer: 'hand_on' }
  | {
      readonly who: 'other';
      readonly person: PersonRef;
      readonly isAway: boolean;
      /** With somebody else in charge, the same wish only is a request. */
      readonly offer: 'take' | 'ask';
    };

export function moderationOf(
  { moderator }: WorkshopState,
  own: Id,
  { mayControl }: Powers,
): Moderation {
  if (moderator === null) return { who: 'nobody', offer: 'take' };
  if (moderator.person.id === own) return { who: 'me', offer: 'hand_on' };
  const { person, isAway } = moderator;
  return { who: 'other', person, isAway, offer: mayControl ? 'take' : 'ask' };
}

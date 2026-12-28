import { isGuest, mayControl, mayModerate, type Right } from '@zukumi/model';
import type { Me, WorkshopState } from '@zukumi/model/service';

export interface Powers {
  /** May start something or ask for the control. */
  readonly mayModerate: boolean;
  /** May change what is going on right now. */
  readonly mayControl: boolean;
}

/** The server decides, this only hides what it would refuse. */
export function powersOf(
  { facilitators, moderator }: WorkshopState,
  { person, role }: Pick<Me, 'person' | 'role'>,
  /** The administration on a visit takes no part in the workshop. */
  { right, isVisit }: { right: Right; isVisit: boolean },
): Powers {
  const isAllowed = mayModerate({
    right,
    isVisit,
    isGuest: isGuest(role),
    isNamed: facilitators.named.includes(person.id),
    mode: facilitators.mode,
  });
  return {
    mayModerate: isAllowed,
    mayControl: mayControl({
      person: person.id,
      right,
      mayModerate: isAllowed,
      moderator: moderator === null ? null : { id: moderator.person.id, isAway: moderator.isAway },
    }),
  };
}

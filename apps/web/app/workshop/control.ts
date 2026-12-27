import {
  isGuest,
  mayControl,
  mayModerate,
  type Me,
  type Right,
  type WorkshopState,
} from '@zukumi/model';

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
      moderator: moderator && { id: moderator.person.id, isAway: moderator.isAway },
    }),
  };
}

/** Whether something is planned or somebody is in charge right now. */
export function isWorkshop({ agenda, moderator, timer }: WorkshopState): boolean {
  return agenda.steps.length > 0 || moderator !== null || timer !== null;
}

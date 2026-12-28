import type { Team } from '@zukumi/model/service';
import { currentMe } from '~/session/session';
import { standingIn, type Standing } from './use-teams';

/** What the signed-in person may do in a team. */
export function useStanding(): (team: Pick<Team, 'role'>) => Standing {
  return (team) => standingIn(team, currentMe.value?.role ?? 'guest');
}

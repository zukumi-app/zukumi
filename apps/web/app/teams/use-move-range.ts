import type { BoardSummary } from '@zukumi/model/service';
import { currentMe } from '~/session/session';
import type { MoveRange } from './place';
import { moveRange } from './place-choices';
import { knownTeams } from './use-teams';

/** Where the signed-in person may take a board, `null` if nowhere. */
export function useMoveRange(): (board: Pick<BoardSummary, 'place' | 'right'>) => MoveRange | null {
  return (board) => {
    const { place } = board;
    const team =
      place.type === 'team' ? knownTeams.value.find(({ id }) => id === place.team.id) : undefined;
    return moveRange(board, {
      person: currentMe.value?.person.id,
      // Being an administrator of the organisation is not enough to take a board out of a team.
      managesTeam: team?.role === 'owner' || team?.role === 'admin',
    });
  };
}

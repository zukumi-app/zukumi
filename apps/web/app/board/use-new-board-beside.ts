import type { Place } from '@zukumi/model/service';
import { showNotice } from '~/notice/notices';
import { useNewBoard } from '~/overview/use-new-board';
import { choiceOf } from '~/teams/place-choices';
import { useStanding } from '~/teams/use-standing';
import { knownTeams, refreshTeams } from '~/teams/use-teams';

/** Creates a board where the open one is, if the person may work there, otherwise a personal one. */
export function useNewBoardBeside(): (place: Place) => Promise<void> {
  const { create } = useNewBoard();
  const standingOf = useStanding();
  const problemText = useProblemText();

  return async (place) => {
    if (place.type === 'personal') {
      await create();
      return;
    }
    try {
      await refreshTeams();
    } catch (error) {
      showNotice({ text: problemText(error) });
      return;
    }
    const team = knownTeams.value.find(({ id }) => id === place.team.id);
    await create(team !== undefined && standingOf(team).mayAddBoards ? choiceOf(place) : undefined);
  };
}

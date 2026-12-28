import type { Id } from '@zukumi/model';
import { loadBoardPeople } from '~/api/routes';
import { showNotice } from '~/notice/notices';
import type { ArrangeMode } from '~/notes/use-arranging';
import type { BoardCore } from './core';

export interface BoardGoalsPart {
  readonly arrange: (mode: ArrangeMode) => void;
  readonly writers: ShallowRef<ReadonlyMap<Id, string>>;
}

/** The frames of the board. */
export function useBoardGoals(core: BoardCore): BoardGoalsPart {
  const { props } = core;
  /** Also of people who have left. Loaded once somebody sorts notes. */
  const writers = shallowRef<ReadonlyMap<Id, string>>(new Map());

  function arrange(mode: ArrangeMode): void {
    core.tools.chooseTool('select');
    core.arranging.arranging.open(mode);
    if (mode !== 'sort') return;
    loadBoardPeople(props.board.id)
      .then((loaded) => {
        writers.value = new Map(
          loaded.people.map((person) => [person.id, core.tellers.personName(person)]),
        );
      })
      .catch((error: unknown) => {
        showNotice({ text: core.tellers.problemText(error) });
      });
  }

  return { arrange, writers };
}

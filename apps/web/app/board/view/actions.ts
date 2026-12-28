import { useFileDrop } from '~/media/use-file-drop';
import { isOffered } from '~/insert/building-blocks';
import { useLaterActions } from '~/selection/later-actions';
import { usePointerPlace } from '~/selection/pointer-place';
import type { BoardCore } from './core';

export interface BoardActionPartsPart {
  readonly pointerPlace: ReturnType<typeof usePointerPlace>;
}

/** Where the pointer is. */
export function useBoardActionParts(core: BoardCore): BoardActionPartsPart {
  const pointerPlace = usePointerPlace(core.elements.host, core.state.engineState);

  return { pointerPlace };
}

export interface BoardActionsPart {
  readonly objectActions: ReturnType<typeof useLaterActions>;
}

/** What a person can do with the selected objects. */
export function useBoardActions(core: BoardCore): BoardActionsPart {
  const objectActions = useLaterActions(
    {
      engineState: core.state.engineState,
      host: core.elements.host,
      selected: core.objects.selected,
    },
    async () => {
      const { actionsOn } = await import('./action-surroundings');
      return () => actionsOn(core);
    },
  );
  useFileDrop(
    core.elements.host,
    () => isOffered('image') && core.phase.mayEdit.value,
    (files, point) =>
      void core.contents.pictures.add(
        files,
        core.actionParts.pointerPlace.boardPoint(point) ?? null,
      ),
  );

  return { objectActions };
}

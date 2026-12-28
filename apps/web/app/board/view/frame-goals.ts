import { withContent, type ObjectOf } from '@zukumi/model';
import { framesInOrder } from '~/frames/frame-order';
import { isFixed } from '~/selection/fixed';
import type { BoardCore } from './core';

export interface BoardFrameGoalsPart {
  readonly frames: ComputedRef<ObjectOf<'frame'>[]>;
  readonly goals: ComputedRef<ObjectOf<'frame'>[]>;
}

/** Frames that take something in. */
export function useBoardFrameGoals(core: BoardCore): BoardFrameGoalsPart {
  const frames = computed(() => {
    toValue(core.state.revision);
    const view = core.desk?.session?.view;
    if (view === undefined) return [];
    return [...view.ids()].flatMap((id) => {
      const object = view.get(id);
      return object?.kind === 'frame' && !isFixed(object, core.habits.mayProtect.value)
        ? [object]
        : [];
    });
  });

  /** Frames the selected objects can be put into, which are neither among them nor within them. */
  const goals = computed(() => {
    const view = core.desk?.session?.view;
    if (view === undefined) return [];
    const moved = withContent(core.state.engineState.value?.selection ?? [], view);
    return framesInOrder(frames.value).filter(({ id }) => !moved.has(id));
  });

  return { frames, goals };
}

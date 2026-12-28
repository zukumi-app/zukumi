import type { EngineState, GestureName } from '@zukumi/engine';
import type { BoardObject, Id, ObjectOf } from '@zukumi/model';
import { useGrid } from '~/arrange/use-grid';
import { useRoom } from '~/arrange/use-room';
import { isFixed } from '~/selection/fixed';
import { useAnchored } from '~/selection/use-anchored';
import type { BoardCore } from './core';

export interface BoardMovablePart {
  readonly isUntouched: ComputedRef<boolean>;
  readonly grid: ReturnType<typeof useGrid>;
  readonly clearing: ShallowRef<readonly Id[] | null>;
  readonly movable: ComputedRef<BoardObject[]>;
  readonly gesture: () => GestureName;
  readonly placeable: ComputedRef<BoardObject[]>;
  readonly isAnchored: (object: BoardObject) => boolean;
  readonly holdsHidden: (object: BoardObject) => boolean;
  readonly room: ReturnType<typeof useRoom>;
  readonly cropped: ShallowRef<ObjectOf<'image'> | null>;
}

/** What of the selection can be moved, and the tools that place it. */
export function useBoardMovable(core: BoardCore): BoardMovablePart {
  const cropped = shallowRef<ObjectOf<'image'> | null>(null);

  /** Objects to be emptied, once the person agrees. */
  const clearing = shallowRef<readonly Id[] | null>(null);

  /** Until the first object is there, whoever puts it on the board. */
  const isUntouched = computed(() => {
    toValue(core.state.revision);
    return core.desk?.session?.isUntouched ?? false;
  });
  const movable = computed(() =>
    core.objects.selected.value.filter((object) => !isFixed(object, core.habits.mayProtect.value)),
  );
  const { isAnchored, holdsHidden } = useAnchored(core.objects.boardView, core.habits.mayProtect);

  /** Without what holds something protected, which would go along. */
  const placeable = computed(() => movable.value.filter((object) => !isAnchored(object)));
  const grid = useGrid({ desk: () => core.desk, movable });
  const gesture = (): EngineState['gesture'] => core.state.engineState.value?.gesture ?? 'none';
  const room = useRoom({ desk: () => core.desk, gesture });

  return {
    isUntouched,
    grid,
    clearing,
    movable,
    gesture,
    placeable,
    isAnchored,
    holdsHidden,
    room,
    cropped,
  };
}

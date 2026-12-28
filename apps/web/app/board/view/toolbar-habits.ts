import { completePreferences, type Preferences } from '@zukumi/model/service';
import { useCoveredHeight } from '~/look/use-covered-height';
import { useHiding } from '~/layout/use-hiding';
import { currentMe } from '~/session/session';
import { gridFor } from '~/settings/snapping';
import { presetNames, presets } from '~/toolbar/chosen-tools';
import type { DeepReadonly } from 'vue';
import type { BoardCore } from './core';

export interface BoardToolbarPart {
  readonly arrangement: ComputedRef<DeepReadonly<Preferences>>;
  readonly snapping: ComputedRef<{
    snapping: 'strong' | 'off' | 'soft';
    grid: { readonly size: number } | null;
  }>;
  readonly showsAllTools: ShallowRef<boolean>;
  readonly toolsets: ComputedRef<{ readonly name: string; readonly tools: readonly string[] }[]>;
}

/** Side, size and habits of the toolbar. */
export function useBoardToolbar(core: BoardCore): BoardToolbarPart {
  const { props } = core;

  /** Side, size and habits of the toolbar. */
  const arrangement = computed(() => currentMe.value?.preferences ?? completePreferences());
  const snapping = computed(() => ({
    snapping: arrangement.value.snapping,
    grid: gridFor(arrangement.value.grid),
  }));

  /** Until the next phase, which may provide others. */
  const showsAllTools = shallowRef(false);

  watch(
    () => props.phaseTools?.join(),
    () => {
      showsAllTools.value = false;
    },
  );

  /** For experts, who have their own ones too. */
  const toolsets = computed(() =>
    core.habits.level.value === 'expert'
      ? [
          ...presetNames.map((name) => ({
            name: core.tellers.text(`toolset.${name}`),
            tools: presets[name],
          })),
          ...arrangement.value.toolsets,
        ]
      : [],
  );

  return { arrangement, snapping, showsAllTools, toolsets };
}

export interface BoardToolbarPlacePart {
  readonly holdToolbar: (isHeld: boolean) => void;
  readonly covered: ReturnType<typeof useCoveredHeight>;
  readonly isToolbarShown: ComputedRef<boolean>;
}

/** Whether the toolbar is shown, and the room it takes. */
export function useBoardToolbarPlace(core: BoardCore): BoardToolbarPlacePart {
  const { arrangement } = core.toolbar;
  const { isShown: isToolbarShown, hold: holdToolbar } = useHiding({
    hides: () => arrangement.value.toolbarHides && !matchMedia('(pointer: coarse)').matches,
    isNeeded: () =>
      (core.state.engineState.value?.tool ?? 'select') !== 'select' ||
      core.state.isShapePickerOpen.value,
    side: () => arrangement.value.toolbarSide,
    canvas: () => core.elements.host.value?.getBoundingClientRect(),
  });
  const covered = useCoveredHeight();

  watch(
    () => [
      arrangement.value.toolbarSide,
      arrangement.value.handedness,
      isToolbarShown.value,
      covered.value,
    ],
    async () => {
      await nextTick();
      core.elements.measure();
    },
  );

  return { holdToolbar, covered, isToolbarShown };
}

import type { BoardObject, Rect } from '@zukumi/model';
import type { BoardCore } from './core';

export interface BoardMeasuresPart {
  readonly areChangesOnTheirWay: ComputedRef<boolean>;
  readonly endInforming: () => void;
  readonly measured: ComputedRef<{
    at: { x: number; y: number };
    object: BoardObject;
    outer: Rect;
  } | null>;
  readonly endMeasuring: () => void;
}

/** What is known about an object. */
export function useBoardMeasures(core: BoardCore): BoardMeasuresPart {
  /** Offline, nobody knows how long it takes. */
  const areChangesOnTheirWay = computed(() => {
    const state = core.state.sessionState.value;
    return state !== null && state.status !== 'saved' && state.status !== 'offline';
  });

  function endInforming(): void {
    core.state.informing.value = null;
    core.places.returnFocus();
  }

  const measured = computed(() => {
    const [object] = core.movable.movable.value;
    const outer = object === undefined ? null : (core.desk?.engine.bounds(object.id) ?? null);
    return core.state.measuringAt.value === null || object === undefined || outer === null
      ? null
      : { at: core.state.measuringAt.value, object, outer };
  });

  function endMeasuring(): void {
    core.state.measuringAt.value = null;
    core.places.returnFocus();
  }

  return { areChangesOnTheirWay, endInforming, measured, endMeasuring };
}

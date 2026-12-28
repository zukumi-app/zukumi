import { tokens } from '@zukumi/design';
import type { Engine } from '@zukumi/engine';
import type { BoardObject } from '@zukumi/model';
import { computed, shallowRef, watch, type ComputedRef, type ShallowRef } from 'vue';
import type { Desk } from '../board/desk';
import { countUnits } from './count-units';

const { gap } = tokens.boardObjects.series;

type GridDesk = Pick<Desk, 'perform' | 'preview'> & {
  readonly engine: Pick<Engine, 'arrangeAsGrid'>;
};

export interface GridSurroundings {
  desk: () => GridDesk | null;
  /** Selected objects that are not locked. */
  readonly movable: ComputedRef<BoardObject[]>;
}

/** Shows the selection as a grid before anything changes. */
export function useGrid({ desk, movable }: GridSurroundings): {
  /** Null while no grid is shown. */
  columns: Readonly<ShallowRef<number | null>>;
  most: ComputedRef<number>;
  start: () => void;
  choose: (columns: number) => void;
  confirm: () => void;
  cancel: () => void;
} {
  const columns = shallowRef<number | null>(null);
  const most = computed(() => countUnits(movable.value));
  let plan: ReturnType<Engine['arrangeAsGrid']> | null = null;

  function choose(wanted: number): void {
    const engine = desk()?.engine;
    if (engine === undefined) return;
    columns.value = Math.min(Math.max(1, wanted), most.value);
    const ids = movable.value.map(({ id }) => id);
    plan = engine.arrangeAsGrid(ids, { columns: columns.value, gap });
    desk()?.preview('grid', plan.objects);
  }

  function confirm(): void {
    const operations = plan?.operations ?? [];
    cancel();
    desk()?.perform(operations);
  }

  function cancel(): void {
    if (columns.value === null) return;
    columns.value = null;
    plan = null;
    desk()?.preview('grid', []);
  }

  // A plan for other objects, or for places that have changed, would be wrong.
  watch(movable, (now, before) => {
    if (now.length !== before.length || now.some((object, index) => object !== before[index])) {
      cancel();
    }
  });

  return {
    columns,
    most,
    start: () => {
      choose(Math.ceil(Math.sqrt(most.value)));
    },
    choose,
    confirm,
    cancel,
  };
}

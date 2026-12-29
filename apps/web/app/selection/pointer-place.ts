import type { EngineState } from '@zukumi/engine';
import type { Point, Rect } from '@zukumi/model';
import { onBeforeUnmount, onMounted, type Ref } from 'vue';

interface PlacedHost {
  contains: (other: Node) => boolean;
  getBoundingClientRect: () => Rect;
}

export interface PointerPlace {
  /** The place on the board under a point of the page. */
  boardPoint: (point: Point) => Point | undefined;
  /** The place under the pointer, or the middle of the view while it is elsewhere. */
  current: () => Point | undefined;
}

export function usePointerPlace(
  host: Readonly<Ref<PlacedHost | null>>,
  engineState: Readonly<Ref<EngineState | null>>,
): PointerPlace {
  let pointer: Point | null = null;

  function onPointermove({ clientX, clientY, target }: PointerEvent): void {
    const isOver = target instanceof Node && host.value?.contains(target) === true;
    pointer = isOver ? { x: clientX, y: clientY } : null;
  }
  onMounted(() => {
    document.addEventListener('pointermove', onPointermove, { passive: true });
  });
  onBeforeUnmount(() => {
    document.removeEventListener('pointermove', onPointermove);
  });

  function boardPoint({ x, y }: Point): Point | undefined {
    const view = engineState.value?.view;
    const box = host.value?.getBoundingClientRect();
    if (view === undefined || box === undefined) return undefined;
    return {
      x: view.center.x + (x - box.x - box.width / 2) / view.zoom,
      y: view.center.y + (y - box.y - box.height / 2) / view.zoom,
    };
  }

  return {
    boardPoint,
    current: () => (pointer === null ? engineState.value?.goal.center : boardPoint(pointer)),
  };
}

import type { Rect } from '@zukumi/model';
import { computed, onBeforeUnmount, shallowRef, watch, type ComputedRef } from 'vue';
import { sideAt, type ToolbarSide } from './slots';

const delay = 1500;

/**
 * Whether a toolbar that hides is shown: while it is needed, while the pointer is at its edge, and a
 * moment longer.
 */
export function useHiding(options: {
  readonly hides: () => boolean;
  readonly isNeeded: () => boolean;
  readonly side: () => ToolbarSide;
  readonly canvas: () => Rect | undefined;
}): { isShown: ComputedRef<boolean>; hold: (isHeld: boolean) => void } {
  const isNear = shallowRef(false);
  const isHeld = shallowRef(false);
  const isLingering = shallowRef(false);
  const isWanted = computed(() => options.isNeeded() || isNear.value || isHeld.value);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function follow(event: Pick<PointerEvent, 'clientX' | 'clientY'>): void {
    const box = options.canvas();
    if (box === undefined || !options.hides()) return;
    const point = { x: event.clientX - box.x, y: event.clientY - box.y };
    isNear.value = sideAt(point, box) === options.side();
  }

  watch(isWanted, (wanted) => {
    clearTimeout(timer);
    isLingering.value = !wanted;
    if (wanted) return;
    timer = setTimeout(() => {
      isLingering.value = false;
    }, delay);
  });
  globalThis.addEventListener('pointermove', follow, { passive: true });
  onBeforeUnmount(() => {
    clearTimeout(timer);
    globalThis.removeEventListener('pointermove', follow);
  });

  return {
    isShown: computed(() => !options.hides() || isWanted.value || isLingering.value),
    hold: (held) => {
      isHeld.value = held;
    },
  };
}

import { computed, onScopeDispose, shallowRef, type ComputedRef } from 'vue';
import type { BarPlace, Size } from './bar-place';

interface Standing {
  /** What the bar is about, and how large it is. */
  readonly key: string;
  readonly place: BarPlace;
}

/**
 * Keeps a bar from jumping: it stays on its side of the same objects as long as there is room, and
 * stands still while a pointer is pressed, whatever grows below it meanwhile.
 */
export function useSteadyPlace(
  about: () => string,
  size: () => Size,
  find: (before: BarPlace['side'] | null) => BarPlace,
): ComputedRef<BarPlace> {
  const isPressed = shallowRef(false);
  const follow = ({ type }: Event): void => {
    isPressed.value = type === 'pointerdown';
  };
  const events = ['pointerdown', 'pointerup', 'pointercancel'] as const;
  for (const type of events) globalThis.addEventListener(type, follow, { capture: true });
  onScopeDispose(() => {
    for (const type of events) globalThis.removeEventListener(type, follow, { capture: true });
  });

  const standing = computed<Standing>((before) => {
    const { width, height } = size();
    const key = `${about()} ${String(width)} ${String(height)}`;
    const isSame = before?.key === key;
    if (isSame && isPressed.value) return before;
    const place = find(isSame ? before.place.side : null);
    // Every picture brings new bounds. Without a change nothing that depends on the bar may follow.
    return isSame && isEqual(place, before.place) ? before : { key, place };
  });
  return computed(() => standing.value.place);
}

function isEqual(a: BarPlace, b: BarPlace): boolean {
  return a.x === b.x && a.y === b.y && a.side === b.side;
}

import { computed, onBeforeUnmount, shallowRef, type ComputedRef } from 'vue';

/** CSS pixels a plus on the canvas needs, for a mouse or for fingers. */
export function usePlusSize(): ComputedRef<number> {
  const coarse = matchMedia('(any-pointer: coarse)');
  const isTouch = shallowRef(coarse.matches);
  const listening = new AbortController();
  const read = () => {
    isTouch.value = coarse.matches;
  };
  coarse.addEventListener('change', read, { signal: listening.signal });
  onBeforeUnmount(() => {
    listening.abort();
  });
  return computed(() => (isTouch.value ? 44 : 24));
}

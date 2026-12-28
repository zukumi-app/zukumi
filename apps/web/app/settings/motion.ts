import type { Preferences } from '@zukumi/model/service';
import { computed, onBeforeUnmount, shallowRef, type ComputedRef } from 'vue';

/** The system wins unless the person decides otherwise here. */
export function isMotionReduced(choice: Preferences['motion'], systemReduces: boolean): boolean {
  return choice === 'system' ? systemReduces : choice === 'reduced';
}

export function useReducedMotion(choice: () => Preferences['motion']): ComputedRef<boolean> {
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  const systemReduces = shallowRef(system.matches);
  const update = () => {
    systemReduces.value = system.matches;
  };
  system.addEventListener('change', update);
  onBeforeUnmount(() => {
    system.removeEventListener('change', update);
  });
  return computed(() => isMotionReduced(choice(), systemReduces.value));
}

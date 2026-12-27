import type { ComputedRef } from 'vue';
import { currentMe } from '../session/session';
import { useSwitch } from '../settings/use-switch';

/** The setting for the pointers of others, for places that switch it with one click. */
export function useOtherPointers(): { areShown: ComputedRef<boolean>; toggle: () => void } {
  const { isOn, toggle } = useSwitch({
    isOn: () => currentMe.value?.preferences.showOtherPointers ?? true,
    change: (showOtherPointers) => ({ showOtherPointers }),
    said: { on: 'board.pointers.shown', off: 'board.pointers.hidden' },
  });
  return { areShown: isOn, toggle };
}

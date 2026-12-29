import { computed, shallowRef } from 'vue';
import { ownHabits } from '../session/habits';

const KEY = 'web-gpu';

/** What is stored tells nobody when it changes. */
const revision = shallowRef(0);

/** Kept on this device and not in the account, because it depends on the graphics card. */
export const usesWebGpu = computed(() => revision.value >= 0 && ownHabits.getItem(KEY) === 'on');

/** Until the page is loaded again. The next board would only fail the same way. */
export const hasWebGpuFailed = shallowRef(false);

export const prefersWebGpu = computed(() => usesWebGpu.value && !hasWebGpuFailed.value);

export function chooseWebGpu(isWanted: boolean): void {
  ownHabits.setItem(KEY, isWanted ? 'on' : 'off');
  revision.value += 1;
}

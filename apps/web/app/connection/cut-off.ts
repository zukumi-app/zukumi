import { onScopeDispose, readonly, shallowRef, watch } from 'vue';
import type { ConnectionState } from './live-connection';

const isLost = shallowRef(false);

/** Whether the open board waits for its connection. Files of the page can be missing then as well. */
export const isCutOff = readonly(isLost);

/** Follows the connection of a board for as long as it is open. */
export function useCutOff(connection: () => ConnectionState['type'] | undefined): void {
  watch(
    connection,
    (type) => {
      isLost.value = type !== 'live' && type !== 'ended';
    },
    { immediate: true, flush: 'sync' },
  );
  onScopeDispose(() => {
    isLost.value = false;
  });
}

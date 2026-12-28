import type { Id } from '@zukumi/model';
import { shallowRef } from 'vue';

/** What is on its way to the board. It outlives the panel, which may be closed and opened meanwhile. */
const settling = shallowRef<ReadonlySet<Id>>(new Set());

export function isSettling(id: Id): boolean {
  return settling.value.has(id);
}

/** Nobody can decide a second time about the same item until this is done or has failed. */
export async function settle(id: Id, putOnBoard: () => Promise<void>): Promise<void> {
  settling.value = new Set([...settling.value, id]);
  try {
    await putOnBoard();
  } finally {
    settling.value = new Set([...settling.value].filter((other) => other !== id));
  }
}

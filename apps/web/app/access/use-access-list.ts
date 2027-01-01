import type { Id } from '@zukumi/model';
import type { AccessList } from '@zukumi/model/service';
import { computed, onScopeDispose, shallowRef, type ComputedRef } from 'vue';
import { createTurns } from '../api/turns';
import type { Choices } from '../api/use-choices';
import { loadAccess } from './routes';

type Apply = (list: AccessList) => AccessList;

/** Shown before the server has answered. */
interface WaitingChange {
  /** A person, or whatever else has a right of its own. */
  readonly subject: string;
  readonly apply: Apply;
}

export interface AccessListState extends Pick<Choices<unknown>, 'isWaiting' | 'settled'> {
  /** With what the person has just changed. `null` until there is an answer. */
  readonly access: ComputedRef<AccessList | null>;
  /** Shows what the server has answered. */
  readonly take: (list: AccessList) => void;
  /** Asks the server again, because something else has changed what people may do. */
  readonly reload: () => Promise<void>;
  /**
   * Shows a change at once and sends it, after earlier ones for the same subject. Fails with the error of
   * the request. Then only this change is taken back, and the list is loaded again without waiting for it.
   */
  readonly change: (
    subject: string,
    apply: Apply,
    request: () => Promise<unknown>,
  ) => Promise<void>;
  /** Whether a change for this subject is still on its way. */
  readonly isSaving: (subject: string) => boolean;
}

/** Who has access to a board, while somebody changes it. */
export function useAccessList(board: Id, afterChange?: () => void): AccessListState {
  const saved = shallowRef<AccessList | null>(null);
  const waiting = shallowRef<readonly WaitingChange[]>([]);
  const turns = createTurns();
  let loads = 0;
  let isShown = true;
  onScopeDispose(() => {
    isShown = false;
  }, true);

  function take(list: AccessList): void {
    saved.value = list;
  }

  /** Only the server knows where a right comes from. Of several answers the last question counts. */
  async function load(): Promise<void> {
    loads += 1;
    const own = loads;
    const list = await loadAccess(board);
    if (own === loads) take(list);
  }

  return {
    access: computed(() => {
      const { value } = saved;
      return value === null ? null : waiting.value.reduce((list, { apply }) => apply(list), value);
    }),
    take,
    reload: load,
    change: async (subject, apply, request) => {
      const own = { subject, apply };
      waiting.value = [...waiting.value, own];
      try {
        await turns.take(subject, request);
        if (saved.value !== null) take(apply(saved.value));
      } catch (error) {
        // The server may know more than the page: the change can have arrived, or somebody else was faster.
        // Why it failed counts more than why the list did not load.
        if (isShown) void load().catch(() => undefined);
        throw error;
      } finally {
        waiting.value = waiting.value.filter((each) => each !== own);
      }
      // Nobody looks at the list any more, so it would only fail for nothing.
      if (!isShown) return;
      afterChange?.();
      await load();
    },
    isSaving: (subject) => waiting.value.some((each) => each.subject === subject),
    isWaiting: () => waiting.value.length > 0,
    settled: turns.settled,
  };
}

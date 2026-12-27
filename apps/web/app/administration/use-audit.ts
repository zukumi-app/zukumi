import type { AuditEvent } from '@zukumi/model';
import { readonly, shallowRef, type Ref } from 'vue';
import { loadAudit, type AuditFilter } from './routes';

export interface AuditState {
  readonly events: Readonly<Ref<readonly AuditEvent[]>>;
  readonly isLoading: Readonly<Ref<boolean>>;
  readonly problem: Readonly<Ref<unknown>>;
  readonly hasMore: Readonly<Ref<boolean>>;
  /** Starts again with the newest events. */
  show(filter: AuditFilter): Promise<void>;
  /** Goes on where the list ends, also after a failure. */
  loadMore(): Promise<void>;
}

/** Loads page by page and only on request, because every look at the log is recorded. */
export function useAudit(): AuditState {
  const events = shallowRef<readonly AuditEvent[]>([]);
  const isLoading = shallowRef(false);
  const problem = shallowRef<unknown>(null);
  const hasMore = shallowRef(false);
  let filter: AuditFilter = { action: null, actor: null };
  let next: string | null = null;

  async function load(): Promise<void> {
    const asked = filter;
    isLoading.value = true;
    problem.value = null;
    try {
      const page = await loadAudit(asked, next);
      // Another choice has been made in the meantime.
      if (asked !== filter) return;
      events.value = [...events.value, ...page.items];
      next = page.next;
      hasMore.value = next !== null;
    } catch (error) {
      if (asked === filter) problem.value = error;
    } finally {
      if (asked === filter) isLoading.value = false;
    }
  }

  return {
    events: readonly(events) as Readonly<Ref<readonly AuditEvent[]>>,
    isLoading: readonly(isLoading),
    problem: readonly(problem),
    hasMore: readonly(hasMore),
    show: (chosen) => {
      filter = { ...chosen };
      next = null;
      events.value = [];
      hasMore.value = false;
      return load();
    },
    loadMore: async () => {
      if (!isLoading.value) await load();
    },
  };
}

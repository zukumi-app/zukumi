import type { Id, LinkRight, Notification } from '@zukumi/model';
import { computed, readonly, shallowRef, type ComputedRef, type Ref } from 'vue';
import { failureCode } from '../api/request';
import { answerRequest } from '../access/routes';
import * as routes from './routes';
import { setUnread } from './unread';

export interface Notifications {
  /** `null` until loaded. */
  readonly items: Readonly<Ref<readonly Notification[] | null>>;
  readonly hasMore: ComputedRef<boolean>;
  /** Loads the first page, later the next one. Fails with the error of the request. */
  loadMore(): Promise<void>;
  markAsRead(id: Id): Promise<void>;
  /** `null` declines. Tells whether the request was still open. Fails with any other error. */
  answer(notification: Notification, right: LinkRight | null): Promise<boolean>;
  /** Everything up to the newest one that is shown. */
  markAllAsRead(): Promise<void>;
}

export function useNotifications(): Notifications {
  const items = shallowRef<readonly Notification[] | null>(null);
  const next = shallowRef<string | null>(null);

  function show(isRead: (notification: Notification) => boolean): void {
    items.value = (items.value ?? []).map((item) =>
      isRead(item) ? { ...item, isRead: true } : item,
    );
  }

  /** Everybody who decides has a notification, so another one may have been faster. */
  function settle(answered: Id): void {
    items.value = (items.value ?? []).map((item) => {
      const { request, ...others } = item;
      return request === answered ? others : item;
    });
  }

  async function markAsRead(id: Id): Promise<void> {
    if (items.value?.find((item) => item.id === id)?.isRead !== false) return;
    setUnread(await routes.markAsRead({ ids: [id] }));
    show((item) => item.id === id);
  }

  return {
    items: readonly(items) as Notifications['items'],
    hasMore: computed(() => next.value !== null),
    loadMore: async () => {
      const page = await routes.loadNotifications(next.value);
      const known = new Set(items.value?.map(({ id }) => id));
      items.value = [...(items.value ?? []), ...page.items.filter(({ id }) => !known.has(id))];
      next.value = page.next;
      setUnread(page.unread);
    },
    markAsRead,
    answer: async ({ id, request }, right) => {
      if (request === undefined) return false;
      let isOpen = true;
      try {
        await answerRequest(request, right);
      } catch (error) {
        if (failureCode(error) !== 'not_found') throw error;
        isOpen = false;
      }
      settle(request);
      await markAsRead(id);
      return isOpen;
    },
    markAllAsRead: async () => {
      const newest = items.value?.[0]?.at;
      if (newest === undefined) return;
      setUnread(await routes.markAsRead({ until: newest }));
      show(() => true);
    },
  };
}

import type { Id } from '@zukumi/model';
import type { LinkRight, Notification } from '@zukumi/model/service';
import { computed, shallowRef, type ComputedRef, type Ref } from 'vue';
import { failureCode } from '../api/request';
import { answerRequest } from '../access/routes';
import { rememberPerson } from '../session/same-person';
import * as routes from './routes';
import { setUnread } from './unread';

export interface Notifications {
  /** `null` until loaded. */
  readonly items: Readonly<Ref<readonly Notification[] | null>>;
  readonly hasMore: ComputedRef<boolean>;
  /** Loads the first page, later the next one. Fails with the error of the request. */
  readonly loadMore: () => Promise<void>;
  readonly markAsRead: (id: Id) => Promise<void>;
  /** `null` declines. Tells whether the request was still open. Fails with any other error. */
  readonly answer: (notification: Notification, right: LinkRight | null) => Promise<boolean>;
  /** Everything up to the newest one that is shown. */
  readonly markAllAsRead: () => Promise<void>;
}

/** Everybody who decides has a notification, so another one may have been faster. */
async function wasOpen(request: Id, right: LinkRight | null): Promise<boolean> {
  try {
    await answerRequest(request, right);
    return true;
  } catch (error) {
    if (failureCode(error) !== 'not_found') throw error;
    return false;
  }
}

function withoutRequest(items: readonly Notification[], answered: Id): readonly Notification[] {
  return items.map((item) => {
    const { request, ...others } = item;
    return request === answered ? others : item;
  });
}

/** A late answer says nothing about whoever is here by then. */
function counterOfPerson(): (unread: number) => void {
  const isSamePerson = rememberPerson();
  return (unread) => {
    if (isSamePerson()) setUnread(unread);
  };
}

export function useNotifications(): Notifications {
  const items = shallowRef<readonly Notification[] | null>(null);
  const next = shallowRef<string | null>(null);
  const count = counterOfPerson();

  function show(ids: ReadonlySet<Id>, isRead: boolean): void {
    items.value = (items.value ?? []).map((item) =>
      ids.has(item.id) ? { ...item, isRead } : item,
    );
  }

  /** Shows it at once, and takes back only this if it fails. */
  async function read(ids: ReadonlySet<Id>, save: () => Promise<number>): Promise<void> {
    show(ids, true);
    try {
      count(await save());
    } catch (error) {
      show(ids, false);
      throw error;
    }
  }

  async function markAsRead(id: Id): Promise<void> {
    if (items.value?.find((item) => item.id === id)?.isRead !== false) return;
    await read(new Set([id]), () => routes.markAsRead({ ids: [id] }));
  }

  return {
    items: computed(() => items.value),
    hasMore: computed(() => next.value !== null),
    loadMore: async () => {
      const page = await routes.loadNotifications(next.value);
      const known = new Set(items.value?.map(({ id }) => id));
      items.value = [...(items.value ?? []), ...page.items.filter(({ id }) => !known.has(id))];
      next.value = page.next;
      count(page.unread);
    },
    markAsRead,
    answer: async ({ id, request }, right) => {
      if (request === undefined) return false;
      const isOpen = await wasOpen(request, right);
      items.value = withoutRequest(items.value ?? [], request);
      // It would only stay marked as new, while the answer has arrived.
      markAsRead(id).catch(() => undefined);
      return isOpen;
    },
    markAllAsRead: async () => {
      const shown = items.value ?? [];
      const newest = shown[0]?.at;
      if (newest === undefined) return;
      const unread = shown.filter(({ isRead }) => !isRead).map(({ id }) => id);
      await read(new Set(unread), () => routes.markAsRead({ until: newest }));
    },
  };
}

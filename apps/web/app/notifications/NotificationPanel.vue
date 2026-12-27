<script setup lang="ts">
import {
  optionalNotificationKinds,
  type LinkRight,
  type Notification,
  type NotificationKind,
} from '@zukumi/model';
import RequestAnswer from '~/access/RequestAnswer.vue';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { currentMe } from '~/session/session';
import NotificationEntry from './NotificationEntry.vue';
import { targetOf } from './target';
import { useNotifications } from './use-notifications';

/** What the person should look at, and which kinds of it they want. */
const emit = defineEmits<{ close: [] }>();
const text = useText();
const problemText = useProblemText();
const preferences = usePreferences();
const personName = usePersonName();
const { items, hasMore, loadMore, markAsRead, markAllAsRead, answer } = useNotifications();

const problem = shallowRef<unknown>(null);
const hasUnread = computed(() => items.value?.some(({ isRead }) => !isRead) === true);

async function load(): Promise<void> {
  problem.value = null;
  try {
    await loadMore();
  } catch (error) {
    problem.value = error;
  }
}

async function attempt(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    showNotice({ text: problemText(error) });
  }
}

async function open(notification: Notification): Promise<void> {
  emit('close');
  void attempt(() => markAsRead(notification.id));
  await navigateTo(targetOf(notification));
}

function decide(notification: Notification, right: LinkRight | null): Promise<void> {
  return attempt(async () => {
    const isAnswered = await answer(notification, right);
    showNotice({ text: isAnswered ? outcome(notification, right) : text('notifications.settled') });
  });
}

function outcome({ by, board }: Notification, right: LinkRight | null): string {
  const name = by === null ? '' : personName(by);
  return right === null
    ? text('notifications.declined', { name })
    : text(`notifications.allowed.${right}`, { name, board: board.name });
}

function choose(kind: NotificationKind, isWanted: boolean): void {
  const wanted = currentMe.value?.preferences.notifications;
  if (wanted === undefined) return;
  void attempt(() => preferences.change({ notifications: { ...wanted, [kind]: isWanted } }));
}

void load();
</script>

<template>
  <USlideover :open="true" :title="text('notifications.title')" @update:open="emit('close')">
    <template #body>
      <div class="flex flex-col gap-6">
        <div v-if="problem" role="alert" class="flex flex-col items-start gap-3">
          <p>{{ problemText(problem) }}</p>
          <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
        </div>
        <p v-else-if="items === null" role="status" class="late">
          {{ text('notifications.loading') }}
        </p>
        <p v-else-if="items.length === 0" class="text-ink-soft">
          {{ text('notifications.empty') }}
        </p>
        <template v-if="items && items.length > 0">
          <UButton
            v-if="hasUnread"
            class="self-start"
            color="neutral"
            variant="outline"
            :label="text('notifications.readAll')"
            @click="attempt(markAllAsRead)"
          />
          <ul class="-mx-2 flex flex-col gap-1">
            <li v-for="notification in items" :key="notification.id">
              <button
                type="button"
                class="w-full rounded-md p-2 text-start hover:bg-hover pointer-coarse:min-h-11"
                @click="open(notification)"
              >
                <NotificationEntry :notification="notification" />
              </button>
              <div
                v-if="notification.request && notification.by"
                role="group"
                :aria-label="text('share.requested', { name: personName(notification.by) })"
                class="ms-12 px-2 pb-2"
              >
                <RequestAnswer :person="notification.by" @answer="decide(notification, $event)" />
              </div>
            </li>
          </ul>
          <UButton
            v-if="hasMore"
            class="self-start"
            color="neutral"
            variant="ghost"
            :label="text('notifications.older')"
            @click="load"
          />
        </template>
        <section
          v-if="currentMe"
          aria-labelledby="notification-kinds"
          class="flex flex-col gap-3 border-t border-line pt-6"
        >
          <h2 id="notification-kinds" class="text-label">{{ text('notifications.choose') }}</h2>
          <USwitch
            v-for="kind in optionalNotificationKinds"
            :key="kind"
            :model-value="currentMe.preferences.notifications[kind]"
            :label="text(`notifications.kind.${kind}`)"
            @update:model-value="choose(kind, $event)"
          />
        </section>
      </div>
    </template>
  </USlideover>
</template>

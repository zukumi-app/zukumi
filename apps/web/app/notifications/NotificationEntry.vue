<script setup lang="ts">
import type { Notification } from '@zukumi/model/service';
import { pastTime } from '~/format/time';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';

/** One notification as a sentence. The server only sends what has happened, not how to say it. */
const { notification } = defineProps<{ notification: Notification }>();
const text = useText();
const formats = useFormats();
const personName = usePersonName();

const sentence = computed(() => {
  const { by, board, teamWithoutOwner } = notification;
  const kind = teamWithoutOwner === undefined ? notification.kind : 'nobody_decides';
  return by === null
    ? text(`notifications.without.${kind}`, { board: board.name })
    : text(`notifications.by.${kind}`, { board: board.name, name: personName(by) });
});
const when = computed(() => {
  const time = pastTime(notification.at, Date.now(), formats.value);
  return time.type === 'now' ? text('notifications.now') : time.text;
});
</script>

<template>
  <span class="flex w-full items-start gap-3">
    <PersonFigure
      v-if="notification.by"
      :id="notification.by.id"
      :name="notification.by.name"
      :color="notification.by.color"
      :picture="notification.by.picture"
      class="h-9"
    />
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span class="break-words" :class="{ 'font-semibold': !notification.isRead }">
        {{ sentence }}
      </span>
      <span class="text-small text-ink-soft">{{ when }}</span>
    </span>
    <span v-if="!notification.isRead" class="mt-1.5 size-2.5 shrink-0 rounded-full bg-signal">
      <span class="sr-only">{{ text('notifications.unread') }}</span>
    </span>
  </span>
</template>

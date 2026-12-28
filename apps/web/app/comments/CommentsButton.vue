<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import { vTip } from '~/look/tip';

/** Opens and closes the list of comments. Says how many threads have something new. */
const { unread, isOpen } = defineProps<{ unread: number; isOpen: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
const text = useText();
</script>

<template>
  <button
    v-tip="{ text: text('comments.title') }"
    type="button"
    class="relative grid size-10 shrink-0 place-items-center rounded-sm hover:bg-hover aria-expanded:bg-active aria-expanded:text-on-active pointer-coarse:size-11"
    :aria-expanded="isOpen"
    @click="emit('toggle')"
  >
    <AppIcon name="comment" />
    <span class="sr-only">{{ text('comments.title') }}</span>
    <span
      v-if="unread > 0"
      class="absolute -end-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1 text-tiny text-on-signal tabular-nums"
    >
      <span aria-hidden="true">{{ unread }}</span>
      <span class="sr-only">{{ text('comments.unread', { count: unread }) }}</span>
    </span>
  </button>
</template>

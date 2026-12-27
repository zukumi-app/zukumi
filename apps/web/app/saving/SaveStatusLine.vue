<script setup lang="ts">
import type { SessionState } from '~/connection/board-session';
import { needsAttention } from './needs-attention';
import { offlineText } from './offline-text';

/** One line about saving. What needs a decision is a button that leads there. */
const { state } = defineProps<{ state: SessionState }>();
const emit = defineEmits<{ open: [] }>();
const text = useText();

const line = computed(() => {
  switch (state.status) {
    case 'offline':
      return offlineText(text, state.waitingObjects);
    case null:
      return '';
    default:
      return text(`saving.${state.status}`);
  }
});
</script>

<template>
  <div class="flex min-w-0 items-center gap-2 text-small text-ink-soft">
    <p class="truncate" :class="{ 'text-ink': state.status === 'offline' }">{{ line }}</p>
    <button
      v-if="needsAttention(state)"
      type="button"
      class="flex min-h-7 pointer-coarse:min-h-11 items-center gap-1.5 rounded-sm bg-signal-soft px-2 whitespace-nowrap text-on-signal-soft"
      @click="emit('open')"
    >
      {{ text('saving.attention') }}
    </button>
  </div>
</template>

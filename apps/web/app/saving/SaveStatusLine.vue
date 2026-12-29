<script setup lang="ts">
import type { SessionState } from '~/connection/session-contract';
import { needsAttention } from './needs-attention';
import { offlineText } from './offline-text';

/** One line about saving. What needs a decision is a button that leads there. */
const { state } = defineProps<{ state: SessionState }>();
const emit = defineEmits<{ open: [] }>();
const text = useText();

const line = computed(() => {
  if (state.status === null) return '';
  if (state.status === 'offline') return offlineText(text, state.waitingObjects);
  return text(`saving.${state.status}`);
});
const missing = computed(() => text('saving.unreadable', { count: state.unreadable }));
</script>

<template>
  <div class="flex min-w-0 items-center gap-2 text-small text-ink-soft">
    <p class="truncate" :class="{ 'text-ink': state.status === 'offline' }">{{ line }}</p>
    <p v-if="state.unreadable > 0" class="truncate text-ink" :title="missing">{{ missing }}</p>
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

<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import { vTip } from '~/look/tip';
import { showNotice } from '~/notice/notices';

/** Adds something right where it stands on the canvas. Locked, it stays and says why. */
const {
  label,
  size,
  reason = undefined,
} = defineProps<{
  label: string;
  size: number;
  /** Why nothing can be added. */
  reason?: string | undefined;
}>();
const emit = defineEmits<{ add: [] }>();

function press(): void {
  if (reason === undefined) emit('add');
  else showNotice({ text: reason });
}
</script>

<template>
  <button
    v-tip="{ text: reason ?? label }"
    type="button"
    class="grid place-items-center rounded-full border-2 border-current bg-canvas select-none hover:bg-hover aria-disabled:text-on-disabled"
    :style="{ width: `${size}px`, height: `${size}px` }"
    :aria-label="label"
    :aria-disabled="reason !== undefined"
    :aria-description="reason"
    @click="press"
  >
    <AppIcon name="add" />
  </button>
</template>

<style scoped>
button[aria-disabled='false'] {
  color: var(--sr-color-selection);
}
</style>

<script setup lang="ts">
import { vStill } from './still';

/** Button with words on a dark bar, a notice or anything else in that colour. */
const { disabled } = defineProps<{
  /** Has no effect right now, but keeps the focus. */
  disabled?: boolean;
}>();
defineSlots<{ default?: () => unknown }>();
</script>

<template>
  <button
    v-still="disabled"
    type="button"
    class="min-h-9 rounded-sm px-2.5 text-label underline underline-offset-4 aria-disabled:no-underline pointer-coarse:min-h-11 pointer-coarse:min-w-11"
    :aria-disabled="disabled ? true : undefined"
  >
    <slot />
  </button>
</template>

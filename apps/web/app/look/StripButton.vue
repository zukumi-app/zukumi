<script setup lang="ts">
/** Button with words on a dark bar, a notice or anything else in that colour. */
const { disabled } = defineProps<{ disabled?: boolean }>();
defineSlots<{ default?: () => unknown }>();
</script>

<template>
  <button
    type="button"
    class="min-h-9 rounded-sm px-2.5 text-label underline underline-offset-4 disabled:no-underline pointer-coarse:min-h-11 pointer-coarse:min-w-11"
    :disabled="disabled"
  >
    <slot />
  </button>
</template>

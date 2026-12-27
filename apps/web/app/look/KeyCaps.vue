<script setup lang="ts">
import type { KeyCap } from './key-cap';

/** Keys that are pressed together, as they are printed on the keyboard. */
const { keys } = defineProps<{ keys: readonly KeyCap[] }>();
</script>

<template>
  <span class="flex shrink-0 gap-1">
    <kbd
      v-for="{ value, ...spoken } in keys"
      :key="value"
      v-bind="spoken"
      class="min-w-6 rounded-note border border-line bg-sunken px-1.5 text-center font-sans text-small text-ink"
      >{{ value }}</kbd
    >
  </span>
</template>

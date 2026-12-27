<script setup lang="ts">
import { textIcons, type TextIconName } from './text-icons';

defineProps<{ name: TextIconName }>();
</script>

<template>
  <svg
    viewBox="0 0 20 20"
    class="size-5 shrink-0 fill-none stroke-current stroke-[1.6]"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="textIcons[name]" />
  </svg>
</template>

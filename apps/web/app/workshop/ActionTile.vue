<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import type { IconName } from '~/look/icons';

/** One of the large buttons that start something for everybody. */
defineProps<{ icon: IconName; label: string }>();
</script>

<template>
  <button
    type="button"
    class="flex min-h-13 min-w-0 items-center gap-2.5 rounded-md border border-edge bg-raised px-3 py-2 text-start text-label hover:bg-hover"
  >
    <AppIcon :name="icon" />
    <span class="min-w-0 break-words">{{ label }}</span>
  </button>
</template>

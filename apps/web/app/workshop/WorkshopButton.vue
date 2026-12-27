<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';

/** Opens the menu of the workshop. Stands there before the menu itself has loaded. */
const { reports = null } = defineProps<{
  /** How many objects somebody has reported. */
  reports?: number | null;
}>();
const text = useText();
</script>

<template>
  <UButton
    color="neutral"
    variant="outline"
    class="relative shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center"
  >
    <AppIcon name="workshop" />
    <span class="max-lg:sr-only">{{ text('workshop.label') }}</span>
    <span
      v-if="reports"
      class="absolute -end-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1 text-tiny text-on-signal tabular-nums"
    >
      <span aria-hidden="true">{{ reports }}</span>
      <span class="sr-only">{{ text('reports.open', { count: reports }) }}</span>
    </span>
  </UButton>
</template>

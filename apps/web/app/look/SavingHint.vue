<script setup lang="ts">
/** Stands beside a choice that already shows, although the server has not answered yet. */
const { isSaving } = defineProps<{ isSaving: boolean }>();
const text = useText();
</script>

<template>
  <span role="status" class="block text-small text-ink-soft empty:sr-only">
    <span v-if="isSaving" class="late">{{ text('common.saving') }}</span>
  </span>
</template>

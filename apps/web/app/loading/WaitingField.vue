<script setup lang="ts">
import { waitForField } from './waiting-field';

/** Stands in for a panel with a field while it loads. */
const { keepsText = false } = defineProps<{
  /** The panel remembers what has been typed when it closes, so Escape forgets nothing. */
  keepsText?: boolean;
}>();
const text = useText();
const field = waitForField(text('common.loading'), keepsText ? 'keeps' : 'forgets');
onBeforeUnmount(field.arrived);
</script>

<template><span hidden /></template>

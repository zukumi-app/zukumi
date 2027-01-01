<script setup lang="ts">
import AppSign from './AppSign.vue';

const text = useText();
</script>

<template>
  <span class="flex min-w-0 items-center gap-(--header-gap) text-title">
    <AppSign />
    <span class="truncate px-1.5">{{ text('app.name') }}</span>
  </span>
</template>

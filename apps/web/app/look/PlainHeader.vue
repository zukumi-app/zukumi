<script setup lang="ts">
import NamedSign from './NamedSign.vue';
</script>

<!-- For pages outside of the app, where nothing leads any further. -->
<template>
  <header class="flex h-(--zk-component-header-height) shrink-0 items-center px-(--header-inset)">
    <NamedSign />
  </header>
</template>

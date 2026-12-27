<script setup lang="ts">
import AppIcon from './AppIcon.vue';

/** Way back for pages beside the overview, above their title. */
const text = useText();
</script>

<template>
  <RouterLink
    to="/"
    class="-ms-2 flex min-h-9 items-center gap-2 self-start rounded-sm px-2 text-label hover:bg-hover pointer-coarse:min-h-11"
  >
    <AppIcon name="arrow" class="rotate-180 rtl:rotate-0" />
    {{ text('common.toOverview') }}
  </RouterLink>
</template>

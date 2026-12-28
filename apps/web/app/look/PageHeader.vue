<script setup lang="ts">
import { isLinkGuest } from '~/joining/link-guest';
import PersonMenu from '~/people/PersonMenu.vue';
import { currentMe } from '~/session/session';
import AppIcon from './AppIcon.vue';
import AppSign from './AppSign.vue';

const text = useText();
</script>

<template>
  <header class="flex h-(--zk-component-header-height) items-center gap-3 px-4 md:px-6">
    <RouterLink
      to="/"
      class="flex min-w-0 items-center gap-2 rounded-sm text-title pointer-coarse:min-h-11"
    >
      <AppSign />
      <span class="truncate">{{ text('app.name') }}</span>
    </RouterLink>
    <RouterLink
      v-if="currentMe && !isLinkGuest"
      to="/search"
      class="ms-auto flex min-h-10 items-center gap-2 rounded-sm px-3 text-label hover:bg-hover pointer-coarse:min-h-11"
    >
      <AppIcon name="search" />
      <span class="max-sm:sr-only">{{ text('menu.search') }}</span>
    </RouterLink>
    <PersonMenu :class="{ 'ms-auto': !currentMe || isLinkGuest }" />
  </header>
</template>

<script setup lang="ts">
import { isLinkGuest } from '~/joining/link-guest';
import PersonMenu from '~/people/PersonMenu.vue';
import { currentMe } from '~/session/session';
import AppIcon from './AppIcon.vue';
import HomeLink from './HomeLink.vue';
import NamedSign from './NamedSign.vue';

/** A page with a field of its own needs no link to the search. */
const { hasSearch } = defineProps<{ hasSearch?: boolean }>();
const text = useText();
const hasLink = computed(() => currentMe.value !== null && !isLinkGuest.value && !hasSearch);
</script>

<template>
  <header
    class="flex h-(--zk-component-header-height) items-center gap-(--header-gap) px-(--header-inset)"
  >
    <HomeLink class="min-w-0"><NamedSign /></HomeLink>
    <RouterLink
      v-if="hasLink"
      to="/search"
      class="ms-auto flex min-h-10 items-center gap-2 rounded-sm px-3 text-label hover:bg-hover pointer-coarse:min-h-11"
    >
      <AppIcon name="search" />
      <span class="max-sm:sr-only">{{ text('menu.search') }}</span>
    </RouterLink>
    <PersonMenu :class="{ 'ms-auto': !hasLink }" />
  </header>
</template>

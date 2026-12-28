<script setup lang="ts">
import type { SearchResultHit, SearchResults } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import TeamMark from '~/teams/TeamMark.vue';
import { usePlaceText } from '~/teams/use-place-text';
import MarkedText from './MarkedText.vue';

/** A board with everything found on it. Each match leads to its place. */
const { found, search } = defineProps<{
  found: SearchResults['boards'][number];
  search: string;
}>();

const placeText = usePlaceText();
const text = useText();
const address = computed(() => `/boards/${found.board.id}`);
/** The name is the heading already. */
const matches = computed(() => found.hits.filter(({ type }) => type !== 'name'));

function addressOf({ type, target }: SearchResultHit): string {
  return target === null ? address.value : `${address.value}#${type}=${target}`;
}
</script>

<template>
  <li class="flex flex-col gap-1 py-4">
    <h3 class="text-label break-words">
      <RouterLink
        :to="address"
        class="inline-flex items-center rounded-sm pointer-coarse:-my-2.5 pointer-coarse:min-h-11"
      >
        <MarkedText :value="found.board.name" :search="search" />
      </RouterLink>
    </h3>
    <p class="flex items-center gap-1.5 text-small text-ink-soft">
      <TeamMark v-if="found.board.place.type === 'team'" :team="found.board.place.team" />
      {{ placeText.place(found.board.place) }}
    </p>
    <ul v-if="matches.length > 0" class="-mx-2">
      <li v-for="hit in matches" :key="`${hit.type}${hit.target}`">
        <RouterLink
          :to="addressOf(hit)"
          class="flex min-h-9 items-center gap-2 rounded-sm px-2 py-1 hover:bg-hover pointer-coarse:min-h-11"
        >
          <AppIcon :name="hit.type === 'comment' ? 'comment' : 'text'" />
          <span class="sr-only">{{ text(`search.kind.${hit.type}`) }}</span>
          <MarkedText :value="hit.text" :search="search" class="min-w-0 break-words" />
        </RouterLink>
      </li>
    </ul>
    <p v-if="found.hasMoreHits" class="text-small text-ink-soft">
      {{ text('search.moreOnBoard') }}
    </p>
  </li>
</template>

<script setup lang="ts">
import { shortestContentSearch } from '@zukumi/model/service';
import { failureCode } from '~/api/request';
import AppIcon from '~/look/AppIcon.vue';
import BackToOverview from '~/look/BackToOverview.vue';
import AppMascot from '~/look/AppMascot.vue';
import PageHeader from '~/look/PageHeader.vue';
import FoundBoard from '~/search/FoundBoard.vue';
import MarkedText from '~/search/MarkedText.vue';
import { useSearch } from '~/search/use-search';
import TeamMark from '~/teams/TeamMark.vue';

defineOptions({ name: 'SearchPage' });

definePageMeta({ areas: ['search'] });

const text = useText();
const problemText = useProblemText();
const route = useRoute();
const router = useRouter();
const search = useSearch();
const { results, searched, isLoading, problem } = search;

const entered = shallowRef(typeof route.query['text'] === 'string' ? route.query['text'] : '');
/** Every match counts, as each has a line of its own. */
const count = computed(() => {
  if (results.value === null) return 0;
  const { boards, teams, projects } = results.value;
  return boards.reduce((sum, { hits }) => sum + hits.length, teams.length + projects.length);
});
const hasNoMatch = computed(
  () => !isLoading.value && problem.value === null && results.value !== null && count.value === 0,
);
const status = computed(() => {
  if (isLoading.value) return text('search.loading');
  if (results.value === null || problem.value !== null) return '';
  if (hasNoMatch.value) return text('search.nothing', { text: searched.value });
  const { boards, next } = results.value;
  const hasMore = next !== null || boards.some(({ hasMoreHits }) => hasMoreHits);
  return text(hasMore ? 'search.countOfMore' : 'search.count', { count: count.value });
});

// The address keeps the text, so that the results are there again after a visit to a board.
watch(searched, (now) => {
  void router.replace({ query: now === '' ? {} : { text: now } });
});
// The link in the header starts over.
watch(
  () => route.query['text'],
  (now) => {
    if (now !== undefined || searched.value === '') return;
    entered.value = '';
    void search.search('');
  },
);
// While the next page loads, a late answer must not change the address any more.
onBeforeRouteLeave(search.stop);

useHead({ title: () => text('search.title') });
void search.search(entered.value);
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <PageHeader />
    <main class="mx-2 mb-2 flex-1 rounded-lg bg-surface px-4 py-6 md:mx-3 md:mb-3 md:p-10">
      <div class="mx-auto flex max-w-[860px] flex-col gap-6">
        <BackToOverview />
        <div class="flex flex-wrap items-center gap-4">
          <AppMascot v-if="!problem" pose="search" class="size-21" />
          <h1 class="text-display">{{ text('search.title') }}</h1>
        </div>
        <form role="search" @submit.prevent="search.search(entered)">
          <UFormField
            :label="text('search.label')"
            :help="text('search.hint', { count: shortestContentSearch })"
          >
            <UInput
              v-model="entered"
              type="search"
              autofocus
              maxlength="200"
              class="w-full"
              @update:model-value="search.type(entered)"
            />
          </UFormField>
        </form>

        <p role="status" class="text-small break-words text-ink-soft empty:sr-only">{{ status }}</p>
        <div v-if="problem" role="alert" class="flex flex-col items-start gap-3">
          <AppMascot v-if="failureCode(problem) === 'offline'" pose="offline" class="size-25" />
          <p>{{ problemText(problem) }}</p>
          <UButton
            color="neutral"
            variant="outline"
            :label="text('common.retry')"
            @click="search.search(entered)"
          />
        </div>

        <template v-if="results && count > 0">
          <section
            v-if="results.teams.length + results.projects.length > 0"
            aria-labelledby="found-teams"
            class="flex flex-col gap-2"
          >
            <h2 id="found-teams" class="text-title">{{ text('search.teams') }}</h2>
            <ul class="-mx-2">
              <li v-for="team in results.teams" :key="team.id">
                <RouterLink :to="`/teams/${team.id}`" class="place">
                  <TeamMark :team="team" />
                  <MarkedText :value="team.name" :search="searched" />
                </RouterLink>
              </li>
              <li v-for="project in results.projects" :key="project.id">
                <RouterLink
                  :to="{ path: `/teams/${project.team.id}`, query: { project: project.id } }"
                  class="place"
                >
                  <AppIcon name="rectangle" />
                  <span class="min-w-0 break-words">
                    <MarkedText :value="project.name" :search="searched" />
                    <span class="block text-small text-ink-soft"
                      ><bdi>{{ project.team.name }}</bdi></span
                    >
                  </span>
                </RouterLink>
              </li>
            </ul>
          </section>

          <section
            v-if="results.boards.length > 0"
            aria-labelledby="found-boards"
            class="flex flex-col gap-2"
          >
            <h2 id="found-boards" class="text-title">{{ text('search.boards') }}</h2>
            <ul class="divide-y divide-line">
              <FoundBoard
                v-for="found in results.boards"
                :key="found.board.id"
                :found="found"
                :search="searched"
              />
            </ul>
            <div v-if="results.next">
              <UButton
                color="neutral"
                variant="outline"
                :label="text('search.more')"
                @click="search.loadMore"
              />
            </div>
          </section>
        </template>
      </div>
    </main>
  </div>
</template>

<style scoped>
.place {
  display: flex;
  align-items: center;
  border-radius: var(--zk-rounded-sm);
  gap: var(--zk-spacing-2);
  min-block-size: 44px;
  padding: 4px 8px;
}

.place:hover {
  background: var(--zk-color-hover);
}
</style>

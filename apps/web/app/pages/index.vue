<script setup lang="ts">
import { languages } from '@zukumi/model';
import { partOfDay } from '~/format/time';
import AppIcon from '~/look/AppIcon.vue';
import MascotLook from '~/look/MascotLook.vue';
import PageHeader from '~/look/PageHeader.vue';
import { arrangeBoards } from '~/overview/arrange';
import BoardCard from '~/overview/BoardCard.vue';
import BoardCommands from '~/overview/BoardCommands.vue';
import { chooseBoards, readChoice, type BoardChoice } from '~/overview/choice';
import { useNewBoard } from '~/overview/use-new-board';
import { useBoards } from '~/overview/useBoards';
import { loadInSpareTime } from '~/loading/spare-time';
import { firstName } from '~/people/figure';
import { currentMe } from '~/session/session';
import TeamNav from '~/teams/TeamNav.vue';
import type { TemplateAttempt } from '~/templates/template-attempt';
import type { OfferedTemplate } from '~/templates/template-list';

const withTexts = useAreaLoader();

const TemplateDialog = defineAsyncComponent(
  withTexts(['templates'], () => import('~/templates/TemplateDialog.vue')),
);

const BoardChoiceBar = defineAsyncComponent(() => import('~/overview/BoardChoice.vue'));

const { locale } = useI18n();
const text = useText();
const problemText = useProblemText();
const route = useRoute();
const router = useRouter();
const boards = useBoards();
const { list, load } = boards;
const { isCreating, create } = useNewBoard();

const arranged = computed(() =>
  list.value.state === 'ready' ? arrangeBoards(list.value.boards, locale.value) : null,
);
const isEmpty = computed(() => list.value.state === 'ready' && list.value.boards.length === 0);
const greeting = computed(() =>
  text(`overview.greeting.${partOfDay(new Date().getHours())}`, {
    name: firstName(currentMe.value?.person.name ?? ''),
  }),
);
const groups = computed(() => {
  if (arranged.value === null) return [];
  const { latest, favorites, recent, others, isLong } = arranged.value;
  const isRest = latest !== undefined || favorites.length > 0;
  return [
    { title: 'overview.favorites', boards: favorites } as const,
    { title: 'overview.recent', boards: recent } as const,
    // A long list has a section of its own, where the person can choose.
    { title: isRest ? 'overview.more' : 'overview.all', boards: isLong ? [] : others } as const,
  ].filter(({ boards }) => boards.length > 0);
});

const choice = computed(() => readChoice(route.query));
const chosen = computed(() =>
  chooseBoards(arranged.value?.others ?? [], choice.value, currentMe.value?.person.id),
);

function choose(change: Partial<BoardChoice>): void {
  void router.replace({ query: { ...route.query, ...change } });
}

/** Guests work on boards they have been invited to. */
const mayCreate = computed(() => currentMe.value?.role !== 'guest');

const isChoosingTemplate = shallowRef(false);
let templateAttempt: TemplateAttempt | null = null;

async function createFrom(template: OfferedTemplate): Promise<void> {
  const { TemplateAttempt } = await import('~/templates/template-attempt');
  templateAttempt ??= new TemplateAttempt();
  const id = await templateAttempt.createBoard(
    template,
    languages.find((offered) => offered === locale.value) ?? 'en',
  );
  await navigateTo(`/boards/${id}`);
}

// Most people come here on their way to a board.
let stopLoading = (): void => undefined;
onMounted(() => {
  stopLoading = loadInSpareTime([() => import('~/pages/boards/[id].vue')]);
});
onScopeDispose(() => {
  stopLoading();
});

const heading = useTemplateRef<HTMLElement>('heading');

void load();
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <PageHeader />
    <main class="room mx-2 mb-2 flex-1 rounded-lg bg-surface px-4 py-6 md:mx-3 md:mb-3 md:p-10">
      <div class="mx-auto flex max-w-[1280px] flex-col gap-10">
        <TeamNav />
        <div class="flex flex-wrap items-center gap-4">
          <h1 ref="heading" tabindex="-1" class="text-display">{{ greeting }}</h1>
          <!-- Keeps its room while the list loads, so that nothing moves afterwards. -->
          <div
            v-if="mayCreate"
            class="flex flex-wrap gap-2 md:ms-auto"
            :class="{ invisible: list.state !== 'ready' }"
          >
            <UButton
              color="neutral"
              variant="outline"
              :label="text('overview.fromTemplate')"
              @click="isChoosingTemplate = true"
            >
              <template #leading><AppIcon name="template" /></template>
            </UButton>
            <UButton
              v-if="!isEmpty"
              :label="text('overview.newBoard')"
              :disabled="isCreating"
              @click="create()"
            >
              <template #leading><AppIcon name="add" /></template>
            </UButton>
          </div>
        </div>

        <MascotLook v-if="isEmpty" class="mx-auto" />
        <div v-if="list.state === 'loading'" class="late" role="status">
          <span class="sr-only">{{ text('overview.loading') }}</span>
          <div class="sheets" aria-hidden="true">
            <div v-for="index in 4" :key="index" class="flex flex-col gap-3">
              <div class="aspect-5/3 rounded-frame bg-sunken" />
              <div class="h-4 w-3/5 rounded-note bg-sunken" />
            </div>
          </div>
        </div>

        <div v-else-if="list.state === 'failed'" role="alert" class="flex max-w-xl flex-col gap-3">
          <h2 class="text-title">{{ text('overview.errorTitle') }}</h2>
          <p>{{ problemText(list.error) }}</p>
          <div>
            <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load">
              <template #leading><AppIcon name="retry" /></template>
            </UButton>
          </div>
        </div>

        <p v-else-if="isEmpty && !mayCreate" class="max-w-[70ch] text-ink-soft">
          {{ text('overview.emptyForGuests') }}
        </p>

        <button
          v-else-if="isEmpty"
          type="button"
          class="first mx-auto my-6 flex flex-col items-center justify-center gap-3 rounded-note bg-note-straw p-6 text-center text-note-ink"
          :disabled="isCreating"
          @click="create()"
        >
          <span class="text-title">{{ text('overview.emptyTitle') }}</span>
          <span class="text-note-meta">{{ text('overview.emptyHint') }}</span>
          <span class="mt-2 flex items-center gap-2 text-label">
            <AppIcon name="add" />
            {{ text('overview.emptyAction') }}
          </span>
        </button>

        <BoardCommands
          v-else-if="arranged"
          v-slot="{ actions }"
          :state="boards"
          @gone="heading?.focus()"
        >
          <section v-if="arranged.latest" aria-labelledby="latest" class="flex flex-col gap-4">
            <h2 id="latest" class="text-title">{{ text('overview.continue') }}</h2>
            <BoardCard :board="arranged.latest" is-large v-on="actions" />
          </section>
          <section
            v-for="group in groups"
            :key="group.title"
            :aria-labelledby="group.title"
            class="flex flex-col gap-4"
          >
            <h2 :id="group.title" class="text-title">{{ text(group.title) }}</h2>
            <ul class="sheets">
              <li v-for="board in group.boards" :key="board.id" class="item">
                <BoardCard :board="board" v-on="actions" />
              </li>
            </ul>
          </section>
          <section v-if="arranged.isLong" aria-labelledby="all" class="flex flex-col gap-4">
            <div class="flex flex-wrap items-end gap-x-4 gap-y-3">
              <h2 id="all" class="flex-1 text-title">{{ text('overview.all') }}</h2>
              <BoardChoiceBar :choice="choice" @choose="choose" />
            </div>
            <p v-if="chosen.length === 0" role="status">{{ text('overview.noMatch') }}</p>
            <ul v-else class="sheets">
              <li v-for="board in chosen" :key="board.id" class="item">
                <BoardCard :board="board" v-on="actions" />
              </li>
            </ul>
          </section>
        </BoardCommands>

        <div v-if="mayCreate && list.state === 'ready'" class="-ms-3">
          <UButton to="/trash" color="neutral" variant="ghost" :label="text('overview.trash')">
            <template #leading><AppIcon name="trash" /></template>
          </UButton>
        </div>
      </div>
    </main>
    <TemplateDialog
      v-if="isChoosingTemplate"
      :use="createFrom"
      @close="isChoosingTemplate = false"
    />
  </div>
</template>

<style scoped>
.sheets {
  display: grid;
  gap: var(--sr-spacing-6) var(--sr-spacing-5);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
}

/* Leaves out what is far away. The size keeps the scroll bar steady. */
.item {
  contain-intrinsic-size: auto 260px;
  content-visibility: auto;
  overflow-clip-margin: 40px;
}

.first {
  width: min(100%, 340px);
  aspect-ratio: 340 / 260;
  border-block-start: 14px solid var(--sr-color-note-edge-shade);
  box-shadow: var(--shadow-above);
  rotate: -1.5deg;
}
</style>

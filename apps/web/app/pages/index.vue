<script setup lang="ts">
import { languages } from '@zukumi/model';
import { failureCode } from '~/api/request';
import FirstNote from '~/first-sentence/FirstNote.vue';
import { unfinishedSentence } from '~/first-sentence/kept-sentence';
import { partOfDay } from '~/format/time';
import { listenForEarlyKeys } from '~/keyboard/early-keys';
import { isFree } from '~/keyboard/free-focus';
import { isMac } from '~/keyboard/platform';
import AppIcon from '~/look/AppIcon.vue';
import AppMascot from '~/look/AppMascot.vue';
import BoardCommands from '~/overview/BoardCommands.vue';
import BoardSections from '~/overview/BoardSections.vue';
import { boardFilters, readChoice, writeChoice, type BoardChoice } from '~/overview/choice';
import { useNewBoard } from '~/overview/use-new-board';
import { keptListPlace, useListPlace } from '~/overview/use-list-place';
import { useBoards } from '~/overview/useBoards';
import { loadInSpareTime } from '~/loading/spare-time';
import { firstName } from '~/people/figure';
import { currentMe } from '~/session/session';
import { endDrag, startDrag } from '~/teams/dragged-board';
import PlaceLayout from '~/teams/PlaceLayout.vue';
import type { TemplateAttempt } from '~/templates/template-attempt';
import type { OfferedTemplate } from '~/templates/template-list';

defineOptions({ name: 'OverviewPage' });

const withTexts = useAreaLoader();

const TemplateDialog = defineAsyncComponent(
  withTexts(['templates'], () => import('~/templates/TemplateDialog.vue')),
);

const { locale } = useI18n();
const text = useText();
const problemText = useProblemText();
const route = useRoute();
const router = useRouter();
const choice = computed(() => readChoice(route.query));
const listPlace = keptListPlace();
const boards = useBoards(
  () => ({}),
  () => choice.value,
  listPlace?.pages,
);
const { list, load, isArriving } = boards;
useListPlace(
  () => list.value,
  listPlace,
  () => !isArriving.value,
);
const { isCreating, create } = useNewBoard();

const isEmpty = computed(() => list.value.state === 'ready' && list.value.visited.length === 0);
/** Stays as long as the page is open, so that greeting and picture always belong together. */
const part = partOfDay(new Date().getHours());
const greeting = computed(() =>
  text(`overview.greeting.${part}`, {
    name: firstName(currentMe.value?.person.name ?? ''),
  }),
);
/** The list shows the mascot itself if nothing is found there. While it loads, nothing changes. */
const isGreeted = shallowRef(true);
watch(list, (now) => {
  if (now.state !== 'ready' || now.chosen.state === 'loading') return;
  const hasNoMatch = now.chosen.state === 'ready' && now.chosen.boards.length === 0;
  isGreeted.value = !hasNoMatch || choice.value.text === '';
});

function choose(change: Partial<BoardChoice>): void {
  void router.replace({
    query: { ...route.query, ...writeChoice({ ...choice.value, ...change }) },
  });
}

/** Guests work on boards they have been invited to. */
const mayCreate = computed(() => currentMe.value?.role !== 'guest');

const person = currentMe.value?.person.id ?? '';
const shownBoards = computed(() =>
  list.value.state === 'ready' ? list.value.visited.map(({ id }) => id) : [],
);
/** Whoever has begun to write goes on, whatever the list says meanwhile. */
const isWriting = shallowRef(false);
const isFirst = computed(
  () =>
    mayCreate.value &&
    (isWriting.value ||
      isEmpty.value ||
      (list.value.state === 'ready' && unfinishedSentence(person, shownBoards.value) !== null)),
);

/** The field above the boards finds them. While they load, the link must not come and go. */
const hasSearch = computed(
  () =>
    list.value.state === 'loading' ||
    (list.value.state === 'ready' && !isEmpty.value && !isFirst.value),
);

/** Whoever types before the list is there may mean the note. */
const earlyKeys = listenForEarlyKeys({ isMac, isFree: () => isFree(document.activeElement) });
watch(
  () => list.value.state !== 'loading',
  // The note takes the focus once it is on the page.
  () => void nextTick().then(earlyKeys.replay),
  { once: true, flush: 'post' },
);
onScopeDispose(earlyKeys.close);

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
const commands = useTemplateRef<InstanceType<typeof BoardCommands>>('commands');

void load();
</script>

<template>
  <PlaceLayout
    :name="text('overview.myOverview')"
    :is-loading="isArriving"
    :has-search="hasSearch"
    @drop="(board, place) => commands?.drop(board, place)"
  >
    <div class="flex flex-wrap items-center gap-4">
      <!-- Keeps its room, so that the greeting does not move. -->
      <div v-if="list.state !== 'failed'" class="size-16">
        <AppMascot v-if="isGreeted" :pose="part" class="size-full" />
      </div>
      <h1 ref="heading" tabindex="-1" class="min-w-0 text-display">{{ greeting }}</h1>
      <!-- Keeps its room. The first note leads to a board and to the templates by itself. -->
      <div v-if="mayCreate" class="flex flex-wrap gap-2 md:ms-auto" :class="{ invisible: isFirst }">
        <UButton
          color="neutral"
          variant="outline"
          :label="text('overview.fromTemplate')"
          @click="isChoosingTemplate = true"
        >
          <template #leading><AppIcon name="template" /></template>
        </UButton>
        <UButton :label="text('overview.newBoard')" :disabled="isCreating" @click="create()">
          <template #leading><AppIcon name="add" /></template>
        </UButton>
      </div>
    </div>

    <FirstNote
      v-if="isFirst"
      :person="person"
      :boards="shownBoards"
      @begun="isWriting = true"
      @template="isChoosingTemplate = true"
    />

    <div v-else-if="list.state === 'loading'" class="late" role="status">
      <span class="sr-only">{{ text('overview.loading') }}</span>
      <div class="sheets" aria-hidden="true">
        <div v-for="index in 4" :key="index" class="flex flex-col gap-3">
          <div class="aspect-5/3 rounded-frame bg-sunken" />
          <div class="h-4 w-3/5 rounded-note bg-sunken" />
        </div>
      </div>
    </div>

    <div v-else-if="list.state === 'failed'" role="alert" class="flex max-w-xl flex-col gap-3">
      <AppMascot v-if="failureCode(list.error) === 'offline'" pose="offline" class="size-25" />
      <h2 class="text-title">{{ text('overview.errorTitle') }}</h2>
      <p>{{ problemText(list.error) }}</p>
      <div>
        <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
      </div>
    </div>

    <p v-else-if="isEmpty" class="max-w-[70ch] text-ink-soft">
      {{ text('overview.emptyForGuests') }}
    </p>

    <BoardCommands
      v-else-if="list.state === 'ready'"
      ref="commands"
      v-slot="{ actions }"
      :state="boards"
      @gone="heading?.focus({ preventScroll: true })"
    >
      <BoardSections
        :state="boards"
        :choice="choice"
        :filters="boardFilters"
        has-latest
        v-on="actions"
        @choose="choose"
        @drag="startDrag"
        @dragend="endDrag"
      />
    </BoardCommands>

    <TemplateDialog
      v-if="isChoosingTemplate"
      :use="createFrom"
      @close="isChoosingTemplate = false"
    />
  </PlaceLayout>
</template>

<style scoped>
.sheets {
  display: grid;
  gap: var(--zk-spacing-6) var(--zk-spacing-5);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
}
</style>

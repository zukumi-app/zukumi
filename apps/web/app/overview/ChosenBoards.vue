<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { BoardFilter, BoardSummary } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import AppMascot from '~/look/AppMascot.vue';
import { showNotice } from '~/notice/notices';
import type { ChosenBoards } from './board-list';
import BoardCard from './BoardCard.vue';
import BoardRow from './BoardRow.vue';
import type { BoardChoice, BoardLayout } from './choice';
import PickedBar from './PickedBar.vue';
import type { PickedBoards } from './use-picked';
import type { BoardsState } from './useBoards';
import ViewMenu from './ViewMenu.vue';

/** The boards of a place, or the part of them the person has chosen, page by page. */
const { chosen, state, choice, filters, layout, above, picked } = defineProps<{
  chosen: ChosenBoards;
  state: BoardsState;
  choice: BoardChoice;
  filters: readonly BoardFilter[];
  layout: BoardLayout;
  /** The board that already stands above the list, if there is one. */
  above: Id | null;
  picked: PickedBoards;
}>();
const emit = defineEmits<{
  choose: [change: Partial<BoardChoice>];
  share: [board: BoardSummary];
  favorite: [board: BoardSummary];
  menu: [board: BoardSummary, at: HTMLElement];
  drag: [event: DragEvent, board: BoardSummary];
  dragend: [];
  pick: [board: BoardSummary];
  moveAll: [];
  trashAll: [];
}>();

const text = useText();
const problemText = useProblemText();
const { change } = usePreferences();
const { isPicking } = picked;

const shown = computed(() =>
  chosen.state === 'ready' ? chosen.boards.filter(({ id }) => id !== above) : [],
);
const hasFavorites = computed(
  () =>
    choice.show === 'favorites' ||
    (state.list.value.state === 'ready' && state.list.value.favorites.length > 0),
);

const title = computed(() =>
  choice.text === ''
    ? text(`overview.showing.${choice.show}`)
    : text('overview.found', { text: choice.text }),
);
const searchPath = computed(
  () => `/search?${new URLSearchParams({ text: choice.text }).toString()}`,
);
const count = computed(() => {
  if (chosen.state !== 'ready') return '';
  const { boards, next } = chosen;
  return text(next === null ? 'overview.count' : 'overview.countOfMore', { count: boards.length });
});

const entries = useTemplateRef<HTMLElement>('entries');
const beyond = useTemplateRef<HTMLElement>('beyond');
const heading = useTemplateRef<HTMLElement>('heading');
const controls = useTemplateRef<HTMLElement>('controls');
const more = useTemplateRef<HTMLElement>('more');
const isLoadingMore = shallowRef(false);
const isGrowing = computed(() => chosen.state === 'ready' && chosen.isGrowing === true);

function focusEntry(index: number, options?: FocusOptions): void {
  const entry = entries.value?.children[index];
  entry?.querySelector<HTMLElement>('a, [role=checkbox]')?.focus(options);
}

/** The button can be gone once all pages are there, while the page itself goes to its old place. */
watch(isGrowing, async () => {
  const place = more.value;
  const hasFocus = place?.contains(document.activeElement) === true;
  const before = entries.value?.children.length ?? 0;
  await nextTick();
  if (hasFocus && !place.isConnected) focusEntry(before, { preventScroll: true });
});

/** Goes on with the first match, or with what helps if there is none. */
async function focusFirst(): Promise<void> {
  await nextTick();
  if (entries.value === null) beyond.value?.querySelector('a')?.focus();
  else focusEntry(0);
}
/** For the button that is gone afterwards. */
async function focusTitle(): Promise<void> {
  await nextTick();
  heading.value?.focus();
}
defineExpose({ focusFirst });

/** Without the button, the focus is nowhere. Some browsers never put it on a button that is clicked. */
function hasMovedOn(): boolean {
  const focused = document.activeElement;
  return focused !== document.body && more.value?.contains(focused) !== true;
}

/** The first new board takes the focus, because the button may be gone or far away. */
async function showMore(): Promise<void> {
  if (chosen.state !== 'ready' || isLoadingMore.value || isGrowing.value) return;
  const before = shown.value.length;
  isLoadingMore.value = true;
  try {
    await state.loadMore();
    await nextTick();
    if (!hasMovedOn()) focusEntry(before);
  } catch (error) {
    showNotice({ text: problemText(error) });
  } finally {
    isLoadingMore.value = false;
  }
}

function showAll(): void {
  emit('choose', { show: 'all', text: '' });
  void focusTitle();
}

function switchFavorites(): void {
  emit('choose', { show: choice.show === 'favorites' ? 'all' : 'favorites' });
}

async function setLayout(overviewLayout: BoardLayout): Promise<void> {
  try {
    await change({ overviewLayout });
  } catch (error) {
    showNotice({ text: problemText(error) });
  }
}

/** The checkboxes load first, so that the keyboard finds them right after the button. */
async function startPicking(): Promise<void> {
  try {
    await import('./BoardPick.vue');
    picked.start();
  } catch (error) {
    showNotice({ text: problemText(error) });
  }
}

function switchPicking(): Promise<void> {
  return isPicking.value ? endPicking() : startPicking();
}

async function endPicking(): Promise<void> {
  picked.stop();
  await nextTick();
  controls.value?.querySelector<HTMLElement>('[aria-haspopup=menu]')?.focus();
}
</script>

<template>
  <section aria-labelledby="all" class="@container flex flex-col gap-4">
    <div ref="controls" class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div class="max-w-full min-w-0">
        <h2 id="all" ref="heading" tabindex="-1" class="text-title break-words">{{ title }}</h2>
        <p role="status" class="min-h-[1lh] text-small text-ink-soft">{{ count }}</p>
      </div>
      <UButton
        v-if="hasFavorites"
        color="neutral"
        variant="outline"
        class="aria-pressed:bg-active aria-pressed:text-on-active"
        :label="text('overview.favorites')"
        :aria-pressed="choice.show === 'favorites'"
        @click="switchFavorites"
      >
        <template #leading><AppIcon name="star" /></template>
      </UButton>
      <ViewMenu
        class="ms-auto"
        :choice="choice"
        :filters="filters"
        :layout="layout"
        :is-picking="isPicking"
        @choose="emit('choose', $event)"
        @layout="setLayout"
        @pick="switchPicking"
      />
    </div>
    <div v-if="choice.text !== ''" ref="beyond">
      <UButton
        :to="searchPath"
        color="neutral"
        variant="outline"
        class="max-w-full"
        :label="text('overview.searchContents')"
      />
    </div>
    <p v-if="chosen.state === 'loading'" class="late">{{ text('overview.loading') }}</p>
    <div
      v-else-if="chosen.state === 'failed'"
      role="alert"
      class="flex max-w-xl flex-col items-start gap-3"
    >
      <p>{{ problemText(chosen.error) }}</p>
      <UButton
        color="neutral"
        variant="outline"
        :label="text('common.retry')"
        @click="state.refresh"
      />
    </div>
    <div v-else-if="chosen.boards.length === 0" class="flex flex-col items-start gap-3">
      <AppMascot v-if="choice.text !== ''" pose="search" class="size-25" />
      <p class="max-w-full break-words">
        {{
          choice.text === ''
            ? text('overview.noMatch')
            : text('overview.nothingFound', { text: choice.text })
        }}
      </p>
      <UButton color="neutral" variant="ghost" :label="text('overview.showAll')" @click="showAll" />
    </div>
    <template v-else>
      <ul ref="entries" :class="layout === 'tiles' ? 'sheets' : 'rows'" aria-labelledby="all">
        <li
          v-for="board in shown"
          :key="board.id"
          :data-board="board.id"
          class="item"
          @dragstart="emit('drag', $event, board)"
          @dragend="emit('dragend')"
        >
          <component
            :is="layout === 'tiles' ? BoardCard : BoardRow"
            :board="board"
            :is-picked="isPicking ? picked.has(board.id) : undefined"
            @share="emit('share', board)"
            @favorite="emit('favorite', board)"
            @menu="(_: BoardSummary, at: HTMLElement) => emit('menu', board, at)"
            @pick="emit('pick', board)"
          />
        </li>
      </ul>
      <div v-if="chosen.next !== null" ref="more">
        <UButton
          color="neutral"
          variant="outline"
          :label="text('overview.showMore')"
          :aria-disabled="isLoadingMore || isGrowing"
          @click="showMore"
        />
      </div>
    </template>
    <PickedBar
      v-if="isPicking"
      :picked="picked"
      @move="emit('moveAll')"
      @trash="emit('trashAll')"
      @end="endPicking"
    />
  </section>
</template>

<style scoped>
.sheets {
  display: grid;
  gap: var(--zk-spacing-6) var(--zk-spacing-5);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
}

.rows {
  border-block-start: 1px solid var(--zk-color-line);
}

/* Leaves out what is far away. The size keeps the scroll bar steady. */
.item {
  content-visibility: auto;
  /* The bar for picked boards must not cover what has the focus. */
  scroll-margin-block-end: 160px;
}

.sheets > .item {
  contain-intrinsic-size: auto 260px;
  overflow-clip-margin: 40px;
}

.rows > .item {
  contain-intrinsic-size: auto 56px;
}

/* The real height, so that nothing moves once an entry comes into sight. */
@container (width >= 720px) {
  .rows > .item {
    contain-intrinsic-size: auto 49px;
  }
}
</style>

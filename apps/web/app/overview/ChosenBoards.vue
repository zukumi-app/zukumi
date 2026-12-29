<script setup lang="ts">
import { limits } from '@zukumi/model';
import type { BoardFilter, BoardSummary } from '@zukumi/model/service';
import AppMascot from '~/look/AppMascot.vue';
import { showNotice } from '~/notice/notices';
import type { ChosenBoards } from './board-list';
import BoardCard from './BoardCard.vue';
import BoardChoiceBar from './BoardChoice.vue';
import BoardRow from './BoardRow.vue';
import type { BoardChoice, BoardLayout } from './choice';
import PhoneChoice from './PhoneChoice.vue';
import PickedBar from './PickedBar.vue';
import { usePicked, type PickedBoards } from './use-picked';
import type { BoardsState } from './useBoards';

/** The part of a long list the person has chosen, page by page. */
const { chosen, state, choice, filters, layout } = defineProps<{
  chosen: ChosenBoards;
  state: BoardsState;
  choice: BoardChoice;
  filters: readonly BoardFilter[];
  layout: BoardLayout;
}>();
const emit = defineEmits<{
  choose: [change: Partial<BoardChoice>];
  share: [board: BoardSummary];
  favorite: [board: BoardSummary];
  menu: [board: BoardSummary, at: HTMLElement];
  drag: [event: DragEvent, board: BoardSummary];
  dragend: [];
  moveAll: [picked: PickedBoards];
  trashAll: [picked: PickedBoards];
}>();

const text = useText();
const problemText = useProblemText();
const { change } = usePreferences();
const picked = usePicked();
const { isPicking } = picked;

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
const none = useTemplateRef<HTMLElement>('none');
const heading = useTemplateRef<HTMLElement>('heading');
const controls = useTemplateRef<HTMLElement>('controls');
const isLoadingMore = shallowRef(false);

function focusEntry(index: number): void {
  entries.value?.children[index]?.querySelector<HTMLElement>('a, [role=checkbox]')?.focus();
}

/** Goes on with the first match, or with what helps if there is none. */
async function focusFirst(): Promise<void> {
  await nextTick();
  if (entries.value === null) none.value?.querySelector<HTMLElement>('a, button')?.focus();
  else focusEntry(0);
}
/** For whatever has led here and is gone afterwards. */
async function focusTitle(): Promise<void> {
  await nextTick();
  heading.value?.focus();
}
defineExpose({ focusFirst, focusTitle });

/** The first new board takes the focus, because the button may be gone or far away. */
async function showMore(): Promise<void> {
  if (chosen.state !== 'ready' || isLoadingMore.value) return;
  const before = chosen.boards.length;
  isLoadingMore.value = true;
  try {
    await state.loadMore();
    await nextTick();
    focusEntry(before);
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

async function setLayout(overviewLayout: BoardLayout): Promise<void> {
  try {
    await change({ overviewLayout });
  } catch (error) {
    showNotice({ text: problemText(error) });
  }
}

function pick(board: BoardSummary): void {
  if (picked.toggle(board)) return;
  showNotice({ text: text('overview.pickLimit', { count: limits.boardsAtOnce }) });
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
  // Only one of them is visible, and only that one takes the focus.
  for (const button of controls.value?.querySelectorAll<HTMLElement>('[data-picks]') ?? []) {
    button.focus();
  }
}
</script>

<template>
  <section aria-labelledby="all" class="@container flex flex-col gap-4">
    <div ref="controls" class="flex items-end gap-x-4 gap-y-3 sm:flex-wrap">
      <div class="min-w-0 flex-1 sm:min-w-40">
        <h2 id="all" ref="heading" tabindex="-1" class="text-title break-words">{{ title }}</h2>
        <p role="status" class="text-small text-ink-soft">{{ count }}</p>
      </div>
      <PhoneChoice
        class="sm:hidden"
        data-picks
        :choice="choice"
        :filters="filters"
        :layout="layout"
        :is-picking="isPicking"
        @choose="emit('choose', $event)"
        @layout="setLayout"
        @pick="switchPicking"
      />
      <BoardChoiceBar
        class="max-sm:hidden"
        :choice="choice"
        :filters="filters"
        :layout="layout"
        @choose="emit('choose', $event)"
        @layout="setLayout"
      />
      <UButton
        data-picks
        color="neutral"
        variant="outline"
        class="aria-pressed:bg-active aria-pressed:text-on-active max-sm:hidden"
        :label="text('overview.pick')"
        :aria-pressed="isPicking"
        @click="switchPicking"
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
    <div v-else-if="chosen.boards.length === 0" ref="none" class="flex flex-col items-start gap-3">
      <AppMascot v-if="choice.text !== ''" pose="search" class="size-25" />
      <p class="max-w-full break-words">
        {{
          choice.text === ''
            ? text('overview.noMatch')
            : text('overview.nothingFound', { text: choice.text })
        }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-if="choice.text !== ''"
          :to="searchPath"
          color="neutral"
          variant="outline"
          :label="text('overview.searchContents')"
        />
        <UButton
          color="neutral"
          variant="ghost"
          :label="text('overview.showAll')"
          @click="showAll"
        />
      </div>
    </div>
    <template v-else>
      <ul ref="entries" :class="layout === 'tiles' ? 'sheets' : 'rows'" aria-labelledby="all">
        <li
          v-for="board in chosen.boards"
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
            @pick="pick"
          />
        </li>
      </ul>
      <div v-if="chosen.next !== null">
        <UButton
          color="neutral"
          variant="outline"
          :label="text('overview.showMore')"
          :disabled="isLoadingMore"
          @click="showMore"
        />
      </div>
    </template>
    <PickedBar
      v-if="isPicking"
      :picked="picked"
      @move="emit('moveAll', picked)"
      @trash="emit('trashAll', picked)"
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
</style>

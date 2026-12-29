<script setup lang="ts">
import type { BoardFilter, BoardSummary } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import { currentMe } from '~/session/session';
import { arrangeBoards } from './arrange';
import BoardCard from './BoardCard.vue';
import { isNarrowed, layoutFor, usualChoice, type BoardChoice } from './choice';
import type { PickedBoards } from './use-picked';
import type { BoardsState } from './useBoards';

/** The boards of a place: a few as they are, many in sections and with a list to choose from. */
const {
  state,
  choice,
  filters,
  label = null,
} = defineProps<{
  state: BoardsState;
  choice: BoardChoice;
  /** What the person can choose to see at this place. */
  filters: readonly BoardFilter[];
  /** Name of the only list at a place where no board leads. Without it, the last one does. */
  label?: string | null;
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

// Most people have too few boards to need these.
const BoardFilterField = defineAsyncComponent(() => import('./BoardFilter.vue'));
const ChosenBoards = defineAsyncComponent(() => import('./ChosenBoards.vue'));
const BoardRow = defineAsyncComponent(() => import('./BoardRow.vue'));

const text = useText();

const actions = {
  share: (board: BoardSummary) => {
    emit('share', board);
  },
  favorite: (board: BoardSummary) => {
    emit('favorite', board);
  },
  menu: (board: BoardSummary, at: HTMLElement) => {
    emit('menu', board, at);
  },
};

const chosen = computed(() =>
  state.list.value.state === 'ready' ? state.list.value.chosen : null,
);
const isLong = computed(() => state.list.value.state === 'ready' && state.list.value.isLong);
const layout = computed(() =>
  layoutFor(
    currentMe.value?.preferences.overviewLayout ?? 'automatic',
    state.list.value.state === 'ready' && state.list.value.isVast,
  ),
);
const hasRows = computed(() => layout.value === 'list');
const arranged = computed(() => {
  if (state.list.value.state !== 'ready') return null;
  const { visited, favorites } = state.list.value;
  return arrangeBoards({ visited, favorites, isLong: isLong.value, hasLatest: label === null });
});
/** Whoever looks for something needs the matches, not the familiar boards. A few are all in the list. */
const leads = computed(() =>
  chosen.value !== null && (!isLong.value || isNarrowed(choice)) ? null : arranged.value,
);
/** A few boards of a place need no order of their own. */
const plain = computed(() =>
  label !== null && chosen.value === null && state.list.value.state === 'ready'
    ? state.list.value.visited
    : null,
);
const groups = computed(() => {
  if (leads.value === null || plain.value !== null) return [];
  const { latest, favorites, recent, others } = leads.value;
  const isRest = latest !== undefined || favorites.length > 0;
  return [
    { title: 'overview.favorites', boards: favorites } as const,
    { title: 'overview.recent', boards: recent } as const,
    { title: isRest ? 'overview.more' : 'overview.all', boards: others } as const,
  ].filter(({ boards }) => boards.length > 0);
});

const list = useTemplateRef<{
  focusFirst: () => Promise<void>;
  focusTitle: () => Promise<void>;
}>('list');
let loads = 0;
/** The focus waits for the matches of what has just been typed. */
let isLeaving = false;

async function focusMatches(): Promise<void> {
  isLeaving = false;
  await list.value?.focusFirst();
}

async function reload(): Promise<void> {
  loads += 1;
  await state.loadChosen();
  loads -= 1;
  if (loads === 0 && isLeaving) await focusMatches();
}

/** The button goes with its section, so the list takes the focus. */
function showFavorites(): void {
  emit('choose', { show: 'favorites' });
  void list.value?.focusTitle();
}

function leaveFilter(wanted: string): void {
  isLeaving = true;
  if (wanted === choice.text && loads === 0) void focusMatches();
}

/** Asks for the filter, or takes it back together with what has been chosen there. */
async function toggleChoice(): Promise<void> {
  const isOffered = chosen.value === null;
  if (!isOffered) emit('choose', usualChoice);
  await state.offerChoice(isOffered);
}

watch([() => choice.show, () => choice.sort, () => choice.text], reload);
</script>

<template>
  <BoardFilterField
    v-if="chosen"
    :text="choice.text"
    @search="emit('choose', { text: $event })"
    @leave="leaveFilter"
  />
  <h2 v-if="plain" class="sr-only">{{ text('overview.all') }}</h2>
  <ul v-if="plain" :class="hasRows ? 'rows' : 'sheets'" :aria-label="label ?? undefined">
    <li
      v-for="board in plain"
      :key="board.id"
      class="item"
      @dragstart="emit('drag', $event, board)"
      @dragend="emit('dragend')"
    >
      <component :is="hasRows ? BoardRow : BoardCard" :board="board" v-on="actions" />
    </li>
  </ul>
  <section v-if="leads?.latest" aria-labelledby="latest" class="flex flex-col gap-4">
    <h2 id="latest" class="text-title">{{ text('overview.continue') }}</h2>
    <BoardCard :board="leads.latest" is-large v-on="actions" />
  </section>
  <section
    v-for="group in groups"
    :key="group.title"
    :aria-labelledby="group.title"
    class="flex flex-col gap-4"
  >
    <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
      <h2 :id="group.title" class="flex-1 text-title">{{ text(group.title) }}</h2>
      <UButton
        v-if="group.title === 'overview.favorites' && leads?.hasMoreFavorites"
        color="neutral"
        variant="ghost"
        :label="text('overview.allFavorites')"
        @click="showFavorites"
      />
    </div>
    <ul :class="hasRows ? 'rows' : 'sheets'">
      <li
        v-for="board in group.boards"
        :key="board.id"
        class="item"
        @dragstart="emit('drag', $event, board)"
        @dragend="emit('dragend')"
      >
        <component :is="hasRows ? BoardRow : BoardCard" :board="board" v-on="actions" />
      </li>
    </ul>
  </section>
  <ChosenBoards
    v-if="chosen"
    ref="list"
    :chosen="chosen"
    :state="state"
    :choice="choice"
    :filters="filters"
    :layout="layout"
    v-on="actions"
    @choose="emit('choose', $event)"
    @drag="(event: DragEvent, board: BoardSummary) => emit('drag', event, board)"
    @dragend="emit('dragend')"
    @move-all="emit('moveAll', $event)"
    @trash-all="emit('trashAll', $event)"
  />
  <!-- A few boards can be seen at a glance, so what helps with many only takes a line below them. -->
  <div v-if="!isLong" class="-ms-3">
    <UButton
      color="neutral"
      variant="ghost"
      class="max-w-full"
      :label="text('overview.arrange')"
      :aria-expanded="chosen !== null"
      @click="toggleChoice"
    >
      <template #leading><AppIcon name="search" /></template>
    </UButton>
  </div>
</template>

<style scoped>
.sheets {
  display: grid;
  gap: var(--zk-spacing-6) var(--zk-spacing-5);
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
}

/* A row follows the room the list has. */
.rows {
  border-block-start: 1px solid var(--zk-color-line);
  container-type: inline-size;
}

/* Leaves out what is far away. The size keeps the scroll bar steady. */
.item {
  content-visibility: auto;
}

.sheets > .item {
  contain-intrinsic-size: auto 260px;
  overflow-clip-margin: 40px;
}

.rows > .item {
  contain-intrinsic-size: auto 56px;
}
</style>

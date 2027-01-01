<script setup lang="ts">
import { limits } from '@zukumi/model';
import type { BoardFilter, BoardSummary } from '@zukumi/model/service';
import { showNotice } from '~/notice/notices';
import { currentMe } from '~/session/session';
import { latestOf, needsList } from './arrange';
import BoardCard from './BoardCard.vue';
import ChosenBoards from './ChosenBoards.vue';
import FilterRoom from './FilterRoom.vue';
import { isUsual, layoutFor, type BoardChoice } from './choice';
import { matchFocus } from './match-focus';
import { usePicked, type PickedBoards } from './use-picked';
import type { BoardsState } from './useBoards';

/** The boards of a place: a field to find them, the one to go on with, and all of them. */
const { state, choice, filters, hasLatest } = defineProps<{
  state: BoardsState;
  choice: BoardChoice;
  /** What the person can choose to see at this place. */
  filters: readonly BoardFilter[];
  /** Whether the board opened last leads all others. */
  hasLatest?: boolean;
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

// Fields are large, and the boards count first.
const BoardFilterField = defineAsyncComponent({
  loader: () => import('./BoardFilter.vue'),
  loadingComponent: FilterRoom,
  delay: 0,
  // Otherwise the page around it takes care of the loading and shows nothing meanwhile.
  suspensible: false,
});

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

const ready = computed(() => (state.list.value.state === 'ready' ? state.list.value : null));
const layout = computed(() =>
  layoutFor(
    currentMe.value?.preferences.overviewLayout ?? 'automatic',
    ready.value?.isVast === true,
  ),
);
/** Whoever looks for something needs the matches, not the familiar board. */
const latest = computed(() =>
  hasLatest && choice.text === '' ? latestOf(ready.value?.visited ?? []) : undefined,
);
/** In any other order, the board has its place in the list as well. */
const above = computed(() => (isUsual(choice) ? (latest.value?.id ?? null) : null));

const picked = usePicked(() =>
  ready.value?.chosen.state === 'ready' ? ready.value.chosen.boards : [],
);
const { isPicking } = picked;
const hasList = computed(() =>
  needsList(ready.value?.visited ?? [], above.value !== null, isPicking.value),
);
/** Can be picked where it stands, so that no other board has to move. */
const isLatestPicked = computed(() =>
  isPicking.value && above.value !== null ? picked.has(above.value) : undefined,
);
function pick(board: BoardSummary): void {
  if (picked.toggle(board)) return;
  showNotice({ text: text('overview.pickLimit', { count: limits.boardsAtOnce }) });
}

const list = useTemplateRef<{ focusFirst: () => Promise<void> }>('list');
const { leave, stay } = matchFocus(
  () => ready.value?.chosen.state === 'loading',
  async () => {
    await list.value?.focusFirst();
  },
);

watch([() => choice.show, () => choice.sort, () => choice.text], state.loadChosen);
// Tiles show who is on the boards, and nobody has asked for that for the rows.
watch(layout, (now) => {
  if (now === 'tiles') void state.refresh();
});
</script>

<template>
  <BoardFilterField
    :text="choice.text"
    @search="emit('choose', { text: $event })"
    @leave="leave($event === choice.text)"
    @stay="stay"
  />
  <section v-if="latest" aria-labelledby="latest" class="flex flex-col gap-4">
    <h2 id="latest" class="text-title">{{ text('overview.continue') }}</h2>
    <BoardCard
      :key="latest.id"
      :board="latest"
      is-large
      :is-picked="isLatestPicked"
      :data-board="latest.id"
      v-on="actions"
      @pick="pick"
    />
  </section>
  <ChosenBoards
    v-if="ready && hasList"
    ref="list"
    :chosen="ready.chosen"
    :state="state"
    :choice="choice"
    :filters="filters"
    :layout="layout"
    :above="above"
    :picked="picked"
    v-on="actions"
    @choose="emit('choose', $event)"
    @drag="(event: DragEvent, board: BoardSummary) => emit('drag', event, board)"
    @dragend="emit('dragend')"
    @pick="pick"
    @move-all="emit('moveAll', picked)"
    @trash-all="emit('trashAll', picked)"
  />
</template>

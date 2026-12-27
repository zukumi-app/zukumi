<script setup lang="ts">
import type { BoardDetails, BoardSummary, PlaceChange } from '@zukumi/model';
import { showNotice } from '~/notice/notices';
import { choiceOf, placeKey } from '~/teams/place';
import { previewPlace } from '~/teams/routes';
import { useMoveRange } from '~/teams/use-move-range';
import { mayCopy } from './may-copy';
import { mayRename } from './may-rename';
import type { BoardsState } from './useBoards';

/** Carries out what the cards of a page ask for, with the menu and the dialogs this needs. */
const { state } = defineProps<{ state: BoardsState }>();
const emit = defineEmits<{ gone: [] }>();

const withTexts = useAreaLoader();
const ShareDialog = defineAsyncComponent(
  withTexts(['sharing'], () => import('~/access/ShareDialog.vue')),
);
const BoardMenu = defineAsyncComponent(withTexts(['boards'], () => import('./BoardMenu.vue')));
const CopyDialog = defineAsyncComponent(withTexts(['boards'], () => import('./CopyDialog.vue')));
const RenameDialog = defineAsyncComponent(
  withTexts(['boards'], () => import('./RenameDialog.vue')),
);
const MoveBoard = defineAsyncComponent(
  withTexts(['teams', 'sharing'], () => import('~/teams/MoveBoard.vue')),
);

const text = useText();
const problemText = useProblemText();

const shared = shallowRef<BoardSummary | null>(null);
const copied = shallowRef<BoardSummary | null>(null);
const renamed = shallowRef<BoardSummary | null>(null);
/** With the place it was dropped on, or `null` if the person still has to choose one. */
const moved = shallowRef<{ board: BoardSummary; to: PlaceChange | null } | null>(null);
const menu = shallowRef<{ board: BoardSummary; at: HTMLElement } | null>(null);

const rangeOf = useMoveRange();
const commands = computed(() => [
  ...(menu.value && mayRename(menu.value.board) ? (['rename'] as const) : []),
  ...(menu.value && rangeOf(menu.value.board) !== null ? (['move'] as const) : []),
  ...(menu.value && mayCopy(menu.value.board) ? (['duplicate'] as const) : []),
  ...(menu.value?.board.right === 'full' ? (['trash'] as const) : []),
]);

const actions = {
  share: (board: BoardSummary) => {
    shared.value = board;
  },
  favorite: (board: BoardSummary) => attempt(() => state.setFavorite(board, !board.isFavorite)),
  menu: (board: BoardSummary, at: HTMLElement) => {
    menu.value = { board, at };
  },
};

async function attempt(action: () => Promise<void>): Promise<boolean> {
  try {
    await action();
    return true;
  } catch (error) {
    showNotice({ text: problemText(error) });
    return false;
  }
}

function carryOut(command: 'rename' | 'move' | 'duplicate' | 'trash'): void {
  if (menu.value === null) return;
  const { board } = menu.value;
  if (command === 'rename') renamed.value = board;
  else if (command === 'move') moved.value = { board, to: null };
  else if (command === 'duplicate') copied.value = board;
  else void trash(board);
}

function rename(board: BoardSummary, name: string): void {
  renamed.value = null;
  void attempt(() => state.rename(board, name));
}

async function trash(board: BoardSummary): Promise<void> {
  const trashing = attempt(() => state.trash(board));
  // The card is gone, and with it the place of the focus.
  emit('gone');
  if (!(await trashing)) return;
  showNotice({
    text: text('overview.trashed', { board: board.name }),
    action: { label: text('common.undo'), run: () => void attempt(() => state.restore(board)) },
  });
}

/** Moves at once unless this changes who has access. Then the person sees it first. */
async function drop(board: BoardSummary, to: PlaceChange): Promise<void> {
  if (placeKey(to) === placeKey(choiceOf(board.place))) return;
  await attempt(async () => {
    const { gainCount, loseCount } = await previewPlace(board.id, to);
    if (gainCount + loseCount > 0) moved.value = { board, to };
    else await move(board, to);
  });
}

async function move(board: BoardSummary, place: PlaceChange): Promise<void> {
  moved.value = null;
  if (!(await attempt(() => state.move(board, place)))) return;
  showNotice({ text: text('overview.moved', { board: board.name }) });
}

function showCopy({ id, name }: BoardDetails): void {
  copied.value = null;
  showNotice({
    text: text('overview.copied', { board: name }),
    action: { label: text('overview.open'), run: () => void navigateTo(`/boards/${id}`) },
  });
  void state.refresh();
}
</script>

<template>
  <slot :actions="actions" :drop="drop" />
  <BoardMenu
    v-if="menu"
    :key="menu.board.id"
    :at="menu.at"
    :commands="commands"
    @choose="carryOut"
    @close="menu = null"
  />
  <CopyDialog v-if="copied" :board="copied" @created="showCopy" @close="copied = null" />
  <RenameDialog
    v-if="renamed"
    :board="renamed"
    @rename="rename(renamed, $event)"
    @close="renamed = null"
  />
  <MoveBoard
    v-if="moved"
    :board="moved.board"
    :to="moved.to"
    @move="move(moved.board, $event)"
    @close="moved = null"
  />
  <ShareDialog v-if="shared" :key="shared.id" :board="shared" @close="shared = null" />
</template>

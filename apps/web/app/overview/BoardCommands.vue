<script setup lang="ts">
import type { BoardCopy, BoardSummary, PlaceChange } from '@zukumi/model/service';
import { sayWhile } from '~/notice/in-background';
import { rememberPlace } from '~/look/keep-place';
import { showNotice } from '~/notice/notices';
import { choiceOf, placeKey } from '~/teams/place-choices';
import { previewPlace } from '~/teams/routes';
import { changesAccess } from '~/teams/changes-access';
import { useMoveRange } from '~/teams/use-move-range';
import { mayCopy } from './may-copy';
import { mayRename } from './may-rename';
import { useBoardCopy } from './use-board-copy';
import { useManyBoards } from './use-many-boards';
import type { PickedBoards } from './use-picked';
import type { BoardsState } from './useBoards';

/** Carries out what the cards of a page ask for, with the menu and the dialogs this needs. */
const { state, onGone } = defineProps<{
  state: BoardsState;
  /** Takes the focus if no board is left to go on with. By then this part may be gone as well. */
  onGone: () => void;
}>();
defineSlots<{ default?: (scope: { actions: typeof actions }) => unknown }>();

const withTexts = useAreaLoader();
const ShareDialog = defineAsyncComponent(
  withTexts(['sharing', 'notifications'], () => import('~/access/ShareDialog.vue')),
);
const BoardMenu = defineAsyncComponent(withTexts(['boards'], () => import('./BoardMenu.vue')));
const CopyDialog = defineAsyncComponent(withTexts(['boards'], () => import('./CopyDialog.vue')));
const RenameDialog = defineAsyncComponent(
  withTexts(['boards'], () => import('./RenameDialog.vue')),
);
const MoveBoard = defineAsyncComponent(
  withTexts(['teams', 'sharing'], () => import('~/teams/MoveBoard.vue')),
);
const MoveBoards = defineAsyncComponent(
  withTexts(['teams', 'sharing'], () => import('~/teams/MoveBoards.vue')),
);

const text = useText();
const problemText = useProblemText();
const copyInBackground = useBoardCopy();

const shared = shallowRef<BoardSummary | null>(null);
const copied = shallowRef<BoardSummary | null>(null);
const renamed = shallowRef<BoardSummary | null>(null);
/** With the place it was dropped on, or `null` if the person still has to choose one. */
const moved = shallowRef<{ board: BoardSummary; to: PlaceChange | null } | null>(null);
const movedTogether = shallowRef<PickedBoards | null>(null);
const menu = shallowRef<{ board: BoardSummary; at: HTMLElement } | null>(null);

/** Where the person has begun, so that they can go on beside it. */
let ownPlace = rememberPlace(null);
let pickedPlace = rememberPlace(null);

function goOnBeside(goOn: () => boolean): void {
  if (!goOn()) onGone();
}

/** Picked last, so most likely in sight. */
function rememberPicked({ boards }: PickedBoards): void {
  const id = boards.value.at(-1)?.id;
  pickedPlace = rememberPlace(
    id === undefined ? null : document.querySelector(`[data-board="${CSS.escape(id)}"]`),
  );
}

const many = useManyBoards(state, () => {
  goOnBeside(pickedPlace);
});
const rangeOf = useMoveRange();
const commands = computed(() => [
  ...(menu.value !== null && mayRename(menu.value.board) ? (['rename'] as const) : []),
  ...(menu.value !== null && rangeOf(menu.value.board) !== null ? (['move'] as const) : []),
  ...(menu.value !== null && mayCopy(menu.value.board) ? (['duplicate'] as const) : []),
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
  moveAll: (picked: PickedBoards) => {
    rememberPicked(picked);
    movedTogether.value = picked;
  },
  trashAll: (picked: PickedBoards) => {
    rememberPicked(picked);
    void many.trashAll(picked);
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
  const { board, at } = menu.value;
  ownPlace = rememberPlace(at);
  if (command === 'rename') renamed.value = board;
  else if (command === 'move') moved.value = { board, to: null };
  else if (command === 'duplicate') copied.value = board;
  else void trash(board);
}

async function rename(board: BoardSummary, name: string): Promise<void> {
  const begun = ownPlace;
  renamed.value = null;
  await attempt(() => state.rename(board, name));
  await nextTick();
  // With another name, the board may have left the matches, and the focus with it.
  if (document.activeElement === document.body) goOnBeside(begun);
}

async function trash(board: BoardSummary): Promise<void> {
  const begun = ownPlace;
  const trashing = attempt(() => state.trash(board));
  // The card is gone, and with it the place of the focus.
  await nextTick();
  goOnBeside(begun);
  if (!(await trashing)) return;
  showNotice({
    text: text('overview.trashed', { board: board.name }),
    action: { label: text('common.undo'), run: () => void attempt(() => state.restore(board)) },
  });
}

/** Moves at once unless this changes who has access. Then the person sees it first. */
async function drop(board: BoardSummary, to: PlaceChange): Promise<void> {
  ownPlace = rememberPlace(document.activeElement);
  if (placeKey(to) === placeKey(choiceOf(board.place))) return;
  await attempt(async () => {
    const preview = await sayWhile(movingText(board), () => previewPlace(board.id, to));
    if (changesAccess(preview)) moved.value = { board, to };
    else await move(board, to);
  });
}

const movingText = ({ name }: BoardSummary): string => text('overview.moving', { board: name });

async function move(board: BoardSummary, place: PlaceChange): Promise<void> {
  moved.value = null;
  const begun = ownPlace;
  const moving = (): Promise<void> => sayWhile(movingText(board), () => state.move(board, place));
  if (!(await attempt(moving))) return;
  await nextTick();
  // It may have left the list of this place.
  if (document.activeElement === document.body) goOnBeside(begun);
  showNotice({ text: text('overview.moved', { board: board.name }) });
}

async function moveAll(boards: readonly BoardSummary[], place: PlaceChange): Promise<void> {
  const picked = movedTogether.value;
  movedTogether.value = null;
  if (picked !== null) await many.moveAll(picked, boards, place);
}

// Boards are also dropped on places outside of the list.
defineExpose({ drop });

function copy(board: BoardSummary, choice: BoardCopy): void {
  copied.value = null;
  void copyInBackground(board, choice, () => void state.refresh());
}
</script>

<template>
  <slot :actions="actions" />
  <BoardMenu
    v-if="menu"
    :key="menu.board.id"
    :at="menu.at"
    :commands="commands"
    @choose="carryOut"
    @close="menu = null"
  />
  <CopyDialog v-if="copied" :board="copied" @copy="copy(copied, $event)" @close="copied = null" />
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
  <MoveBoards
    v-if="movedTogether"
    :boards="movedTogether.boards.value"
    @move="moveAll"
    @close="movedTogether = null"
  />
  <ShareDialog v-if="shared" :key="shared.id" :board="shared" @close="shared = null" />
</template>

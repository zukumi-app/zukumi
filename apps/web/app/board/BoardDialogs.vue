<script setup lang="ts">
import type { BoardCopy, BoardDetails, PlaceChange } from '@zukumi/model/service';
import { sayWhile } from '~/notice/in-background';
import { showNotice } from '~/notice/notices';
import CopyDialog from '~/overview/CopyDialog.vue';
import { useBoardCopy } from '~/overview/use-board-copy';
import MoveBoard from '~/teams/MoveBoard.vue';
import { moveBoard } from '~/teams/routes';
import { refreshTeams } from '~/teams/use-teams';
import DetailsDialog from './DetailsDialog.vue';

/** The dialogs of the overview for the board that is open. */
const { board, shown, objects } = defineProps<{
  board: BoardDetails;
  shown: 'details' | 'duplicate' | 'move';
  /** How many the person sees. */
  objects: number;
}>();
const emit = defineEmits<{ close: []; moved: [board: BoardDetails] }>();

const text = useText();
const problemText = useProblemText();
const copyInBackground = useBoardCopy();
/** A board knows its own team only. The dialog offers all the others as well. */
const areTeamsThere = shallowRef(false);
const isMoving = shallowRef(false);

function fail(error: unknown): void {
  showNotice({ text: problemText(error) });
  emit('close');
}

if (shown === 'move') {
  refreshTeams().then(() => {
    areTeamsThere.value = true;
  }, fail);
}

async function move(place: PlaceChange): Promise<void> {
  isMoving.value = true;
  try {
    const moving = text('overview.moving', { board: board.name });
    const moved = await sayWhile(moving, () => moveBoard(board.id, place));
    if (moved !== undefined) emit('moved', moved);
    showNotice({ text: text('overview.moved', { board: board.name }) });
    emit('close');
  } catch (error) {
    fail(error);
  }
}

function copy(choice: BoardCopy): void {
  emit('close');
  void copyInBackground(board, choice);
}
</script>

<template>
  <DetailsDialog
    v-if="shown === 'details'"
    :board="board"
    :objects="objects"
    @close="emit('close')"
  />
  <CopyDialog
    v-else-if="shown === 'duplicate'"
    :board="board"
    @copy="copy"
    @close="emit('close')"
  />
  <MoveBoard
    v-else-if="!isMoving"
    :board="board"
    :are-teams-coming="!areTeamsThere"
    @move="move"
    @close="emit('close')"
  />
</template>

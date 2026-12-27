<script setup lang="ts">
import type { BoardDetails, PlaceChange } from '@zukumi/model';
import { showNotice } from '~/notice/notices';
import CopyDialog from '~/overview/CopyDialog.vue';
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
    emit('moved', await moveBoard(board.id, place));
    showNotice({ text: text('overview.moved', { board: board.name }) });
    emit('close');
  } catch (error) {
    fail(error);
  }
}

function showCopy({ id, name }: BoardDetails): void {
  emit('close');
  showNotice({
    text: text('overview.copied', { board: name }),
    action: { label: text('overview.open'), run: () => void navigateTo(`/boards/${id}`) },
  });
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
    @created="showCopy"
    @close="emit('close')"
  />
  <MoveBoard
    v-else-if="areTeamsThere && !isMoving"
    :board="board"
    @move="move"
    @close="emit('close')"
  />
</template>

<script setup lang="ts">
import type { BoardSummary } from '@zukumi/model/service';
import PersonFigure from '~/people/PersonFigure.vue';
import TeamMark from '~/teams/TeamMark.vue';
import { usePlaceText } from '~/teams/use-place-text';
import BoardActions from './BoardActions.vue';
import BoardName from './BoardName.vue';
import { useVisitText } from './use-visit-text';

/** A board as one line of a long list, without a picture. */
withDefaults(
  defineProps<{
    board: BoardSummary;
    /** Missing as long as nobody picks boards. */
    isPicked?: boolean | undefined;
  }>(),
  { isPicked: undefined },
);
const emit = defineEmits<{
  share: [board: BoardSummary];
  favorite: [board: BoardSummary];
  menu: [board: BoardSummary, at: HTMLElement];
  pick: [board: BoardSummary];
}>();

const placeText = usePlaceText();
const visitText = useVisitText();
</script>

<template>
  <div class="row relative" :class="{ picked: isPicked }">
    <TeamMark v-if="board.place.type === 'team'" :team="board.place.team" class="mark" />
    <span v-else class="mark grid w-6 place-items-center">
      <PersonFigure
        :id="board.place.owner.id"
        :name="board.place.owner.name"
        :color="board.place.owner.color"
        :picture="board.place.owner.picture"
        class="h-7"
      />
    </span>
    <BoardName
      :board="board"
      :is-picked="isPicked"
      class="name min-w-0 text-label"
      @pick="emit('pick', $event)"
    />
    <span class="detail min-w-0 text-small break-words">{{ placeText.listed(board) }}</span>
    <span class="detail text-small">{{ visitText(board) }}</span>
    <BoardActions
      v-if="isPicked === undefined"
      :board="board"
      class="actions"
      @share="emit('share', $event)"
      @favorite="emit('favorite', $event)"
      @menu="(chosen, at) => emit('menu', chosen, at)"
    />
  </div>
</template>

<style scoped>
.row {
  --name-ring: -2px;

  display: grid;
  align-items: center;
  border-block-end: 1px solid var(--zk-color-line);
  column-gap: var(--zk-spacing-3);
  grid-template-columns: auto minmax(0, 1fr) auto;
  min-block-size: 56px;
  padding: 6px 4px;
}

.row:hover {
  background: var(--zk-color-hover);
}

.row.picked {
  background: var(--zk-color-active);
  color: var(--zk-color-on-active);
}

.mark,
.actions {
  grid-row: 1 / span 3;
}

.name,
.detail {
  grid-column: 2;
}

.actions {
  grid-column: 3;
}

.row:not(.picked) .detail {
  color: var(--zk-color-ink-soft);
}

/* Follows the room of the list, which is smaller beside the teams. */
@container (width >= 720px) {
  .row {
    grid-template-columns: auto minmax(0, 1fr) 200px 180px 108px;
    min-block-size: 48px;
  }

  .mark,
  .actions {
    grid-row: auto;
  }

  .name,
  .detail,
  .actions {
    grid-column: auto;
  }
}

@container (width >= 720px) {
  @media (pointer: coarse) {
    .row {
      grid-template-columns: auto minmax(0, 1fr) 200px 180px 132px;
    }
  }
}
</style>

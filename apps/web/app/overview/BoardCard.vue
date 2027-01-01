<script setup lang="ts">
import type { BoardSummary } from '@zukumi/model/service';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import TeamMark from '~/teams/TeamMark.vue';
import { usePlaceText } from '~/teams/use-place-text';
import BoardActions from './BoardActions.vue';
import BoardName from './BoardName.vue';
import BoardPreview from './BoardPreview.vue';
import { useVisitText } from './use-visit-text';

/** A board as a sheet of paper. The large one invites to continue. */
const props = withDefaults(
  defineProps<{
    board: BoardSummary;
    isLarge?: boolean;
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

const text = useText();
const personName = usePersonName();
const placeText = usePlaceText();
const visitText = useVisitText();
const formats = useFormats();

const discardedOn = computed(() => {
  if (props.board.discardAt === undefined) return null;
  const format = new Intl.DateTimeFormat(formats.value, { dateStyle: 'long' });
  return text('overview.discardedOn', { date: format.format(new Date(props.board.discardAt)) });
});
const present = computed(() =>
  text('overview.present', {
    names: new Intl.ListFormat(formats.value).format(props.board.present.map(personName)),
  }),
);
</script>

<template>
  <article class="card relative flex flex-col gap-3" :class="{ large: isLarge }">
    <BoardPreview :board="board.id" class="sheet rounded-frame" />
    <div class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <h3 :class="isLarge ? 'text-display' : 'text-label'">
          <BoardName
            :board="board"
            :is-picked="isPicked"
            :class="{ 'line-clamp-2': isPicked === undefined }"
            @pick="emit('pick', $event)"
          />
        </h3>
        <p class="mt-0.5 flex items-center gap-1.5 text-small text-ink-soft">
          <TeamMark v-if="board.place.type === 'team'" :team="board.place.team" />
          <span class="min-w-0 break-words">{{ placeText.listed(board) }}</span>
        </p>
        <p class="text-small text-ink-soft">{{ visitText(board) }}</p>
        <p v-if="discardedOn" class="text-small">{{ discardedOn }}</p>
        <div v-if="board.present.length > 0" class="mt-2 flex items-center gap-2 text-small">
          <span class="flex -space-x-1">
            <PersonFigure
              v-for="person in board.present.slice(0, 5)"
              :id="person.id"
              :key="person.id"
              :name="person.name"
              :color="person.color"
              :picture="person.picture"
              class="h-7"
            />
          </span>
          <span class="line-clamp-2">{{ present }}</span>
        </div>
      </div>
      <BoardActions
        v-if="isPicked === undefined"
        :board="board"
        class="actions"
        @share="emit('share', $event)"
        @favorite="emit('favorite', $event)"
        @menu="(chosen, at) => emit('menu', chosen, at)"
      />
    </div>
  </article>
</template>

<style scoped>
.sheet {
  aspect-ratio: 5 / 3;
  box-shadow: var(--shadow-on);
  outline: 1px solid var(--zk-color-line);
}

.card:hover .sheet,
.card:focus-within .sheet {
  box-shadow: var(--shadow-above);
}

/* What is chosen stays visible, the rest waits for the pointer or the keyboard. */
@media (hover: hover) {
  .card:not(:hover, :focus-within) .actions :deep(button:not([aria-pressed='true'])) {
    opacity: 0;
  }
}

@media (width >= 820px) {
  .large {
    flex-direction: row;
    align-items: center;
    gap: var(--zk-spacing-6);
  }

  .large .sheet {
    flex: 0 0 min(55%, 480px);
  }

  .large > :last-child {
    flex: 1;
  }
}
</style>

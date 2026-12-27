<script setup lang="ts">
import type { BoardSummary } from '@zukumi/model';
import { pastTime } from '~/format/time';
import AppIcon from '~/look/AppIcon.vue';
import PersonFigure from '~/people/PersonFigure.vue';
import { usePersonName } from '~/people/use-person-name';
import TeamMark from '~/teams/TeamMark.vue';
import { usePlaceText } from '~/teams/use-place-text';
import BoardPreview from './BoardPreview.vue';
import { mayCopy } from './may-copy';
import { mayRename } from './may-rename';

/** A board as a sheet of paper. The large one invites to continue. */
const { board, isLarge = false } = defineProps<{ board: BoardSummary; isLarge?: boolean }>();
const emit = defineEmits<{
  share: [board: BoardSummary];
  favorite: [board: BoardSummary];
  menu: [board: BoardSummary, at: HTMLElement];
}>();

const text = useText();
const personName = usePersonName();
const placeText = usePlaceText();
const formats = useFormats();

function openMenu({ currentTarget }: MouseEvent): void {
  if (currentTarget instanceof HTMLElement) emit('menu', board, currentTarget);
}

const place = computed(() => placeText.listed(board));
const visit = computed(() => {
  if (board.visitedAt === null) return text('overview.neverOpened');
  const time = pastTime(board.visitedAt, Date.now(), formats.value);
  switch (time.type) {
    case 'now':
      return text('overview.openedNow');
    case 'relative':
      return text('overview.opened', { time: time.text });
    case 'date':
      return text('overview.openedOn', { date: time.text });
  }
});
const discardedOn = computed(() => {
  if (board.discardAt === undefined) return null;
  const format = new Intl.DateTimeFormat(formats.value, { dateStyle: 'long' });
  return text('overview.discardedOn', { date: format.format(new Date(board.discardAt)) });
});
const present = computed(() =>
  text('overview.present', {
    names: new Intl.ListFormat(formats.value).format(board.present.map(personName)),
  }),
);
</script>

<template>
  <article class="card relative flex flex-col gap-3" :class="{ large: isLarge }">
    <BoardPreview :board="board.id" class="sheet rounded-frame" />
    <div class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <h3 :class="isLarge ? 'text-display' : 'text-label'">
          <RouterLink :to="`/boards/${board.id}`" class="link line-clamp-2 break-words">
            {{ board.name }}
          </RouterLink>
        </h3>
        <p class="mt-0.5 flex items-center gap-1.5 text-small text-ink-soft">
          <TeamMark v-if="board.place.type === 'team'" :team="board.place.team" />
          <span class="min-w-0 break-words">{{ place }}</span>
        </p>
        <p class="text-small text-ink-soft">{{ visit }}</p>
        <p v-if="discardedOn" class="text-small">{{ discardedOn }}</p>
        <div v-if="board.present.length > 0" class="mt-2 flex items-center gap-2 text-small">
          <span class="flex -space-x-1">
            <PersonFigure
              v-for="person in board.present.slice(0, 5)"
              :id="person.id"
              :key="person.id"
              :color="person.color"
              class="h-7"
            />
          </span>
          <span class="line-clamp-2">{{ present }}</span>
        </div>
      </div>
      <div class="relative z-1 flex shrink-0">
        <button
          v-if="!board.isVisit"
          type="button"
          class="action favorite"
          :aria-label="text('overview.addFavorite', { board: board.name })"
          :aria-pressed="board.isFavorite"
          @click="emit('favorite', board)"
        >
          <AppIcon name="star" />
        </button>
        <button
          v-if="board.right === 'full'"
          type="button"
          class="action"
          :aria-label="text('overview.shareBoard', { board: board.name })"
          @click="emit('share', board)"
        >
          <AppIcon name="share" />
        </button>
        <button
          v-if="mayRename(board) || mayCopy(board) || board.right === 'full'"
          type="button"
          class="action"
          :aria-label="text('overview.more_actions', { board: board.name })"
          aria-haspopup="menu"
          @click="openMenu"
        >
          <AppIcon name="more" />
        </button>
      </div>
    </div>
  </article>
</template>

<style scoped>
.sheet {
  aspect-ratio: 5 / 3;
  box-shadow: var(--shadow-on);
  outline: 1px solid var(--sr-color-line);
}

.card:hover .sheet,
.card:focus-within .sheet {
  box-shadow: var(--shadow-above);
}

/* The whole card opens the board, while its name stays the only link. */
.link::after {
  position: absolute;
  content: '';
  inset: 0;
}

.link:focus-visible {
  outline: none;
}

.link:focus-visible::after {
  border-radius: var(--sr-rounded-frame);
  outline: 2px solid var(--sr-color-focus);
  outline-offset: 6px;
}

.action {
  display: grid;
  block-size: 36px;
  border-radius: var(--sr-rounded-sm);
  inline-size: 36px;
  place-items: center;
}

.action:hover {
  background: var(--sr-color-hover);
}

.favorite[aria-pressed='true'] :deep(path) {
  fill: currentColor;
}

@media (pointer: coarse) {
  .action {
    block-size: 44px;
    inline-size: 44px;
  }
}

/* What is chosen stays visible, the rest waits for the pointer or the keyboard. */
@media (hover: hover) {
  .card:not(:hover, :focus-within) .action:not([aria-pressed='true']) {
    opacity: 0;
  }
}

@media (width >= 820px) {
  .large {
    flex-direction: row;
    align-items: center;
    gap: var(--sr-spacing-6);
  }

  .large .sheet {
    flex: 0 0 min(55%, 480px);
  }

  .large > :last-child {
    flex: 1;
  }
}
</style>

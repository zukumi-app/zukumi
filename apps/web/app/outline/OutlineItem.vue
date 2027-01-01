<script setup lang="ts">
import type { BoardObject } from '@zukumi/model';
import { aboutObject } from './about';
import { linesOf } from './object-words';

/** One object of the list. Choosing it selects the same object on the board. */
const {
  object,
  language,
  holder = null,
  author = null,
  ends = null,
  votes = null,
  person = null,
  isSelected,
  isStop,
  isWritten,
} = defineProps<{
  object: BoardObject;
  /** What is written on the board is in this language, also for a voice that reads it out. */
  language: string;
  /** What holds the object, if it is no frame. */
  holder?: BoardObject | null;
  /** Who has written a note, if everybody may see that. */
  author?: string | null;
  /** What a connector connects. */
  ends?: string | null;
  votes?: string | null;
  /** Whom a figure stands for, or who takes care of the object. */
  person?: string | null;
  isSelected: boolean;
  /** Tab leads to one entry only, the arrow keys to all others. */
  isStop: boolean;
  /** Its text stands in the field below. */
  isWritten: boolean;
}>();
const text = useText();
const { locale } = useI18n();
const dayOf = useDayName();

const about = computed(() => aboutObject(object, { holder, author, votes, person, dayOf }, text));
const lines = computed(() => linesOf(object, text));
const isWordless = computed(() =>
  ['stroke', 'hidden_sheet', 'person_figure'].includes(object.kind),
);
</script>

<template>
  <button
    type="button"
    class="entry flex min-h-11 w-full flex-col justify-center gap-0.5 rounded-sm px-2 py-1.5 text-start hover:bg-hover aria-pressed:bg-active aria-pressed:text-on-active"
    :data-entry="object.id"
    :tabindex="isStop ? 0 : -1"
    :aria-pressed="isSelected"
  >
    <span class="text-small" :class="{ 'text-ink-soft': !isSelected }">{{ about }}</span>
    <span v-if="!isWritten && !isWordless">
      <span v-if="ends" class="block break-words">{{ ends }}</span>
      <span
        v-for="(line, index) in lines"
        :key="index"
        :lang="language"
        :dir="line.direction"
        class="block break-words whitespace-pre-line"
        ><template v-for="(part, place) in line.parts" :key="place"
          ><bdi v-if="part.isAdded" :lang="locale">{{ part.words }}</bdi
          ><template v-else>{{ part.words }}</template></template
        ></span
      >
      <span v-if="!ends && lines.length === 0" :class="{ 'text-ink-soft': !isSelected }">{{
        text('board.describe.empty')
      }}</span>
    </span>
  </button>
</template>

<style scoped>
/* Entries out of sight are not drawn, which would cut off a ring around them. */
.entry:focus-visible {
  outline-offset: -2px;
}
</style>

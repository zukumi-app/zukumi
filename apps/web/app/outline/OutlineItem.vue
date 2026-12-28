<script setup lang="ts">
import type { BoardObject } from '@zukumi/model';
import { aboutObject } from './about';
import { wordsOf } from './object-words';

/** One object of the list. Choosing it selects the same object on the board. */
const {
  object,
  holder = null,
  author = null,
  ends = null,
  votes = null,
  isSelected,
  isStop,
  isWritten,
} = defineProps<{
  object: BoardObject;
  /** What holds the object, if it is no frame. */
  holder?: BoardObject | null;
  /** Who has written a note, if everybody may see that. */
  author?: string | null;
  /** What a connector connects. */
  ends?: string | null;
  votes?: string | null;
  isSelected: boolean;
  /** Tab leads to one entry only, the arrow keys to all others. */
  isStop: boolean;
  /** Its text stands in the field below. */
  isWritten: boolean;
}>();
const text = useText();

const about = computed(() => aboutObject(object, { holder, author, votes }, text));
const words = computed(() => [ends, wordsOf(object)].filter(Boolean).join('\n'));
const isWordless = computed(() => object.kind === 'stroke' || object.kind === 'hidden_sheet');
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
      <span v-if="words !== ''" class="break-words whitespace-pre-line">{{ words }}</span>
      <span v-else :class="{ 'text-ink-soft': !isSelected }">{{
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

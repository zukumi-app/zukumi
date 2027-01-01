<script setup lang="ts">
import type { Id } from '@zukumi/model';
import { fullSize } from '@zukumi/model/service';
import { useFirstSentence } from './use-first-sentence';

/** The note on an empty overview. Whoever writes in it is on a board already. */
const { person, boards } = defineProps<{ person: Id; boards: readonly Id[] }>();
const emit = defineEmits<{ begun: []; template: [] }>();

const text = useText();
const problemText = useProblemText();
const place = useTemplateRef<HTMLElement>('place');
const { isBegun, problem, tryAgain } = useFirstSentence(person, boards, place);

watch(isBegun, (is) => {
  if (is) emit('begun');
});
</script>

<template>
  <div class="mx-auto my-6 flex w-full max-w-md flex-col items-center gap-6">
    <!-- Only keeps the room and the place in the order of the page. -->
    <div ref="place" class="note-place" :style="{ '--first-note-scale': fullSize }" tabindex="0" />
    <div v-if="problem" role="alert" class="flex flex-col items-center gap-3 text-center">
      <p>{{ text('overview.first.kept') }} {{ problemText(problem) }}</p>
      <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="tryAgain" />
    </div>
    <!-- Keeps its room, so that nothing moves while somebody writes. -->
    <UButton
      v-else
      color="neutral"
      variant="ghost"
      :class="{ invisible: isBegun }"
      :label="text('overview.fromTemplate')"
      @click="emit('template')"
    />
  </div>
</template>

<style>
.note-place {
  width: calc(var(--zk-component-note-width) * var(--first-note-scale));
  height: calc(var(--zk-component-note-height) * var(--first-note-scale));
  outline: none;
}

.first-sentence {
  position: absolute;
  width: calc(var(--zk-component-note-width) * var(--first-note-scale));
  height: calc(var(--zk-component-note-height) * var(--first-note-scale));
}

.first-sentence.laid {
  overflow: hidden;
  pointer-events: none;
}

.first-sentence > .paper {
  position: absolute;
  width: calc(var(--zk-component-note-width) * var(--first-note-scale));
  height: calc(var(--zk-component-note-height) * var(--first-note-scale));
  border-block-start: calc(14px * var(--first-note-scale)) solid var(--zk-color-note-edge-shade);
  border-radius: calc(var(--zk-component-note-rounded) * var(--first-note-scale));
  background: var(--zk-component-note-background-color);
  box-shadow: var(--shadow-above);
  color: var(--zk-color-note-meta);
  font-size: calc(20px * var(--first-note-scale));
  line-height: var(--zk-typography-small-line-height);
  padding: var(--zk-spacing-1) calc(var(--zk-component-note-padding) * var(--first-note-scale));
  text-align: center;
}

.first-sentence:not(:has(textarea:placeholder-shown)) > .paper {
  color: transparent;
}

.first-sentence > textarea:not(.writing-field) {
  --inset: calc(var(--zk-component-note-padding) * var(--first-note-scale));

  position: absolute;
  box-sizing: border-box;
  border: 0;
  background: none;
  color: var(--zk-component-note-text-color);
  font-family: var(--zk-typography-board-font-family);
  font-weight: var(--zk-typography-board-font-weight);
  inset-block-start: var(--inset);
  left: var(--inset);
  outline: none;
  overflow: hidden;
  padding-inline: 0;
  resize: none;
  text-align: center;
  text-rendering: geometricprecision;
  transform: scale(calc(1 / var(--enlarged)));
  transform-origin: 0 0;
  width: calc((100% - 2 * var(--inset)) * var(--enlarged));
}

.first-sentence > textarea::placeholder {
  color: transparent;
}
</style>

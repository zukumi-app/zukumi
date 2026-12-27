<script setup lang="ts">
import type { Id } from '@zukumi/model';
import { noteTotals } from './note-totals';
import type { RoundMoment } from './round-moment';
import type { RoundProgress } from './use-board-round';

/** Tells everybody during a round who sees what and how far the others are. Never names. */
const { moment, progress, framesOf, isDone, mayWrite, mayControl, isBusy } = defineProps<{
  moment: RoundMoment;
  progress: RoundProgress | null;
  /** All frames of the board with their names. */
  framesOf: () => readonly { readonly id: Id; readonly name: string }[];
  isDone: boolean;
  mayWrite: boolean;
  mayControl: boolean;
  isBusy: boolean;
}>();
const emit = defineEmits<{ done: [isDone: boolean]; continue: [] }>();
const text = useText();
const details = useId();

const isOpen = shallowRef(false);

const status = computed(() => {
  const { phase, count } = moment;
  if (phase === 'revealing') return text('rounds.revealing');
  if (count === null) return null;
  return text(phase === 'announced' ? 'rounds.announced' : 'rounds.countdown', { count });
});
const noteCount = computed(() =>
  (progress?.notes ?? []).reduce((sum, { count }) => sum + count, 0),
);
const totals = computed(() => (isOpen.value ? noteTotals(progress?.notes ?? [], framesOf()) : []));
const isWriting = computed(() => moment.phase === 'running' || moment.phase === 'countdown');
const promises = computed(() => {
  switch (moment.round.names) {
    case 'shown':
      return [text('rounds.promise.shown')];
    case 'withheld':
      return [text('rounds.promise.hidden'), text('rounds.promise.withheld')];
    case 'anonymous':
      return [
        text('rounds.promise.hidden'),
        text('rounds.promise.anonymous'),
        text('rounds.promise.limit'),
      ];
  }
});
</script>

<template>
  <div class="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
    <!-- Screen readers hear every phase once, not every second. -->
    <p v-if="status" aria-live="off" class="text-title tabular-nums">{{ status }}</p>
    <!-- Takes its room before the first report, so that no button moves away under the pointer. -->
    <p v-if="isWriting" class="text-small tabular-nums" :class="{ invisible: !progress }">
      {{ text('rounds.progress', { done: progress?.done ?? 0, total: progress?.total ?? 0 }) }}
    </p>
    <p v-if="isWriting" class="text-small tabular-nums" :class="{ invisible: !progress }">
      {{ text('rounds.notes', { count: noteCount }) }}
    </p>
    <button
      type="button"
      class="control"
      :aria-expanded="isOpen"
      :aria-controls="details"
      @click="isOpen = !isOpen"
    >
      {{ text('rounds.details') }}
    </button>
    <button
      v-if="mayControl && moment.phase === 'countdown'"
      type="button"
      class="control"
      :disabled="isBusy"
      @click="emit('continue')"
    >
      {{ text('rounds.goOn') }}
    </button>
    <button
      v-if="mayWrite && moment.phase === 'running'"
      type="button"
      class="control"
      :disabled="isBusy"
      @click="emit('done', !isDone)"
    >
      {{ text(isDone ? 'rounds.notDone' : 'rounds.done') }}
    </button>
    <div v-show="isOpen" :id="details" class="w-full text-small">
      <p v-for="promise in promises" :key="promise">{{ promise }}</p>
      <!-- A part of the board has a frame around it, the whole board has nothing to see. -->
      <p v-if="moment.round.area.type === 'board'">{{ text('rounds.wholeBoard') }}</p>
      <ul v-if="totals.length > 0" class="tabular-nums">
        <li v-for="{ frame, count } in totals" :key="frame ?? ''">
          {{
            frame === null
              ? text('rounds.outsideFrames', { count })
              : text('rounds.inFrame', { name: frame, count })
          }}
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.control {
  border-radius: var(--sr-rounded-sm);
  font-size: var(--sr-typography-label-font-size);
  font-weight: var(--sr-typography-label-font-weight);
  min-block-size: 36px;
  padding-inline: 10px;
  text-decoration: underline;
  text-underline-offset: 4px;
}

.control:disabled {
  text-decoration: none;
}

@media (pointer: coarse) {
  .control {
    min-block-size: 44px;
  }
}
</style>

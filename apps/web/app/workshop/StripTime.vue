<script setup lang="ts">
import type { CurrentTime } from './current-time';
import { clockText, spokenDuration } from './duration';

/** Shows the seconds to everyone. Screen readers find the time here, but hear only what matters. */
const { time, isPausedShown } = defineProps<{
  time: CurrentTime;
  /** Whoever can go on sees the button for it instead of a word. */
  isPausedShown: boolean;
}>();
const text = useText();
const formats = useFormats();

const isOver = computed(() => time.rest === 0);
const hasHours = computed(() => (time.rest ?? 0) >= 3_600_000);
</script>

<template>
  <p v-if="time.rest !== null" class="flex shrink-0 items-baseline gap-2">
    <span v-if="time.isPaused" class="text-small" :class="{ 'sr-only': !isPausedShown }">{{
      text('workshop.timer.paused')
    }}</span>
    <span v-if="isOver" class="text-label text-notice-signal">
      {{ text('workshop.timer.over') }}
    </span>
    <span v-else role="timer" aria-live="off" class="text-title tabular-nums">
      <span
        aria-hidden="true"
        class="clock"
        :class="{ long: hasHours, 'opacity-60': time.isPaused }"
        >{{ clockText(time.rest) }}</span
      >
      <span class="sr-only">
        {{ text('workshop.timer.left', { time: spokenDuration(time.rest, formats) }) }}
      </span>
    </span>
  </p>
</template>

<style scoped>
/* As wide as the longest time, so that nothing moves with the seconds. */
.clock {
  display: inline-block;
  min-inline-size: 5ch;
  text-align: center;
}

.clock.long {
  min-inline-size: 7ch;
}
</style>

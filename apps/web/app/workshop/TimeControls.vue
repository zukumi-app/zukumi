<script setup lang="ts">
import type { TimeChange } from '@zukumi/model';
import { vTip } from '~/look/tip';
import type { CurrentTime } from './current-time';

const { time, isHidden, isBusy } = defineProps<{
  time: CurrentTime;
  /** Whether a round is running. Its end is the reveal, also while the timer shows the time. */
  isHidden: boolean;
  isBusy: boolean;
}>();
const emit = defineEmits<{ change: [change: TimeChange]; remove: [] }>();
const text = useText();

const additions = [
  { count: 1, change: 'add_minute' },
  { count: 5, change: 'add_five_minutes' },
] as const;
const isOver = computed(() => time.rest === 0);
</script>

<template>
  <div
    role="group"
    :aria-label="text('workshop.timer.title')"
    class="flex flex-wrap items-center gap-1"
  >
    <template v-if="!isOver && time.rest !== null">
      <button
        type="button"
        class="control"
        :disabled="isBusy"
        @click="emit('change', time.isPaused ? 'resume' : 'pause')"
      >
        <!-- Both words take the same place, so that the button stays under the pointer. -->
        <span class="grid *:[grid-area:1/1]">
          <span :class="{ invisible: time.isPaused }">{{ text('workshop.timer.pause') }}</span>
          <span :class="{ invisible: !time.isPaused }">{{ text('workshop.timer.resume') }}</span>
        </span>
      </button>
    </template>
    <template v-if="time.rest !== null">
      <!-- Short beside the clock, so that everything stays in one line. -->
      <button
        v-for="{ count, change } in additions"
        :key="count"
        v-tip="{ text: text('workshop.timer.addMinutes', { count }) }"
        type="button"
        class="control"
        :aria-label="text('workshop.timer.addMinutes', { count })"
        :disabled="isBusy"
        @click="emit('change', change)"
      >
        {{ text('workshop.timer.add', { count }) }}
      </button>
    </template>
    <!-- A vote is ended where it is shown, also without a time. -->
    <button
      v-if="isHidden ? time.of === 'timer' || !isOver : time.of === 'timer' && !isOver"
      type="button"
      class="control"
      :disabled="isBusy"
      @click="emit('change', 'end')"
    >
      {{ text(isHidden ? 'rounds.reveal' : 'workshop.timer.end') }}
    </button>
    <button
      v-if="time.of === 'timer' && isOver"
      type="button"
      class="control"
      :disabled="isBusy"
      @click="emit('remove')"
    >
      {{ text('workshop.timer.remove') }}
    </button>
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
    min-inline-size: 44px;
  }
}
</style>

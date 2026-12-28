<script setup lang="ts">
import type { TimeChange } from '@zukumi/model/service';
import StripButton from '~/look/StripButton.vue';
import { vTip } from '~/look/tip';
import type { CurrentTime } from './current-time';

const { time, isHidden, isBusy } = defineProps<{
  time: CurrentTime;
  /** Whether a round is running. Its end is the reveal, also while the timer shows the time. */
  isHidden: boolean;
  isBusy: boolean;
}>();
const emit = defineEmits<{
  change: [change: TimeChange];
  extend: [change: TimeChange];
  remove: [];
}>();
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
      <StripButton :disabled="isBusy" @click="emit('change', time.isPaused ? 'resume' : 'pause')">
        <!-- Both words take the same place, so that the button stays under the pointer. -->
        <span class="grid *:[grid-area:1/1]">
          <span :class="{ invisible: time.isPaused }">{{ text('workshop.timer.pause') }}</span>
          <span :class="{ invisible: !time.isPaused }">{{ text('workshop.timer.resume') }}</span>
        </span>
      </StripButton>
    </template>
    <template v-if="time.rest !== null">
      <!-- Short beside the clock, so that everything stays in one line. -->
      <StripButton
        v-for="{ count, change } in additions"
        :key="count"
        v-tip="{ text: text('workshop.timer.addMinutes', { count }) }"
        :aria-label="text('workshop.timer.addMinutes', { count })"
        @click="emit('extend', change)"
      >
        {{ text('workshop.timer.add', { count }) }}
      </StripButton>
    </template>
    <!-- A vote is ended where it is shown, also without a time. -->
    <StripButton
      v-if="isHidden ? time.of === 'timer' || !isOver : time.of === 'timer' && !isOver"
      :disabled="isBusy"
      @click="emit('change', 'end')"
    >
      {{ text(isHidden ? 'rounds.reveal' : 'workshop.timer.end') }}
    </StripButton>
    <StripButton v-if="time.of === 'timer' && isOver" :disabled="isBusy" @click="emit('remove')">
      {{ text('workshop.timer.remove') }}
    </StripButton>
  </div>
</template>

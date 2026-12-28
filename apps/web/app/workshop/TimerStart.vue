<script setup lang="ts">
import { durationFrom, timerSuggestions } from './duration';

/** One click for the usual times, two fields for any other. */
const { isBusy } = defineProps<{ isBusy: boolean }>();
const emit = defineEmits<{ start: [durationMs: number] }>();
const text = useText();

/** An empty field gives back a text. */
const minutes = shallowRef<number | string>(5);
const seconds = shallowRef<number | string>(0);
const isRefused = shallowRef(false);
const problem = useId();

function start(): void {
  const duration = durationFrom(Number(minutes.value), Number(seconds.value));
  isRefused.value = duration === null;
  if (duration !== null) emit('start', duration);
}
</script>

<template>
  <form class="flex flex-col gap-3" novalidate @submit.prevent="start">
    <div role="group" :aria-label="text('workshop.timer.choices')" class="flex flex-wrap gap-2">
      <UButton
        v-for="count in timerSuggestions"
        :key="count"
        color="neutral"
        variant="outline"
        class="pointer-coarse:min-h-11"
        :label="text('workshop.timer.suggestion', { count })"
        :disabled="isBusy"
        @click="emit('start', count * 60_000)"
      />
    </div>
    <div class="flex flex-wrap items-end gap-2">
      <label class="flex flex-col gap-1 text-small">
        {{ text('workshop.timer.minutes') }}
        <UInput
          v-model="minutes"
          type="number"
          :aria-invalid="isRefused"
          :aria-describedby="isRefused ? problem : undefined"
          inputmode="numeric"
          min="0"
          max="180"
          class="w-20"
        />
      </label>
      <label class="flex flex-col gap-1 text-small">
        {{ text('workshop.timer.seconds') }}
        <UInput
          v-model="seconds"
          type="number"
          :aria-invalid="isRefused"
          :aria-describedby="isRefused ? problem : undefined"
          inputmode="numeric"
          min="0"
          max="59"
          class="w-20"
        />
      </label>
      <UButton type="submit" :label="text('workshop.timer.start')" :disabled="isBusy" />
    </div>
    <p v-if="isRefused" :id="problem" role="alert" class="text-small text-danger">
      {{ text('workshop.timer.outOfRange') }}
    </p>
  </form>
</template>

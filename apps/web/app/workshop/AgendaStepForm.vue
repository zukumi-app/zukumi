<script setup lang="ts">
import { limits } from '@zukumi/model';
import type { AgendaStep, RoundSettings } from '@zukumi/model/service';
import type { VoteArea } from '~/votes/vote-area';
import { activities, placeOf, withActivity, withNames, withPlace } from './agenda';
import { timerSuggestions } from './duration';
import ToolChoice from './ToolChoice.vue';

const { step, frames } = defineProps<{ step: AgendaStep; frames: readonly VoteArea[] }>();
const emit = defineEmits<{ change: [step: AgendaStep] }>();
const text = useText();

const wholeBoard = 'board';
const minute = 60_000;

const kinds = computed(() =>
  activities.map((value) => ({ value, label: text(`agenda.activity.${value}`) })),
);
const names = computed(() =>
  (['shown', 'withheld', 'anonymous'] as const).map((value) => ({
    value,
    label: text(`rounds.names.${value}`),
  })),
);
const isShowing = computed(() => step.activity.type === 'show');
const areas = computed(() => [
  ...(isShowing.value ? [] : [{ value: wholeBoard, label: text('vote.board') }]),
  ...frames.map(({ id, name }) => ({ value: id, label: name })),
]);
/** A time from elsewhere, such as a template, stays on offer. */
const durations = computed(() => {
  const own = (step.durationMs ?? 0) / minute;
  const offered = new Set<number>([...timerSuggestions, ...(own === 0 ? [] : [own])]);
  return [
    { value: 0, label: text('vote.unlimited') },
    ...[...offered]
      .sort((a, b) => a - b)
      .map((count) => ({ value: count, label: text('workshop.timer.suggestion', { count }) })),
  ];
});

function ask(question: string): void {
  if (step.activity.type !== 'vote') return;
  const settings = { ...step.activity.settings, question };
  emit('change', { ...step, activity: { ...step.activity, settings } });
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <UFormField :label="text('workshop.brief')">
      <UInput
        :model-value="step.brief"
        :maxlength="limits.briefCharacters"
        class="w-full"
        @update:model-value="emit('change', { ...step, brief: String($event) })"
      />
    </UFormField>
    <div class="grid grid-cols-2 gap-3">
      <UFormField :label="text('agenda.kind')">
        <USelect
          :model-value="step.activity.type"
          :items="kinds"
          class="w-full"
          @update:model-value="
            emit('change', withActivity(step, $event as AgendaStep['activity']['type']))
          "
        />
      </UFormField>
      <UFormField :label="text('workshop.timer.choices')">
        <USelect
          :model-value="(step.durationMs ?? 0) / minute"
          :items="durations"
          class="w-full"
          @update:model-value="
            emit('change', { ...step, durationMs: $event === 0 ? null : Number($event) * minute })
          "
        />
      </UFormField>
      <UFormField v-if="frames.length > 0" :label="text('vote.area')" class="col-span-2">
        <USelect
          :model-value="placeOf(step, frames) ?? wholeBoard"
          :items="areas"
          class="w-full"
          @update:model-value="
            emit('change', withPlace(step, $event === wholeBoard ? null : String($event)))
          "
        />
      </UFormField>
      <p v-else-if="isShowing" class="col-span-2">{{ text('presentation.noFrames') }}</p>
    </div>
    <ToolChoice
      v-if="step.activity.type === 'open'"
      :tools="step.tools"
      @change="emit('change', { ...step, tools: $event })"
    />
    <UFormField
      v-if="step.activity.type === 'hidden'"
      :label="text('rounds.names.label')"
      :help="text(`rounds.promise.${step.activity.settings.names}`)"
    >
      <USelect
        :model-value="step.activity.settings.names"
        :items="names"
        class="w-full"
        @update:model-value="emit('change', withNames(step, $event as RoundSettings['names']))"
      />
    </UFormField>
    <UFormField v-if="step.activity.type === 'vote'" :label="text('vote.question')">
      <UInput
        :model-value="step.activity.settings.question"
        :maxlength="limits.voteQuestionCharacters"
        class="w-full"
        @update:model-value="ask(String($event))"
      />
    </UFormField>
  </div>
</template>

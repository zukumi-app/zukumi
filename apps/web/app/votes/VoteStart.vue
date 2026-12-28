<script setup lang="ts">
import type { VoteArea } from './vote-area';
import { limits } from '@zukumi/model';
import { timerSuggestions } from '~/workshop/duration';
import type { ServerClock } from '~/workshop/server-clock';
import { useAttempt } from '~/workshop/use-attempt';
import { endFrom, endRange, usualEnd } from './end-date';
import type { Voting } from './use-voting';

const { voting, clock, frames } = defineProps<{
  voting: Voting;
  /** The server decides whether an end is possible. */
  clock: Pick<ServerClock, 'at'>;
  frames: readonly VoteArea[];
}>();
const emit = defineEmits<{ started: [] }>();
/** Belongs to the menu, so that a click beside it does not take away what has been typed. */
const question = defineModel<string>('question', { required: true });
const text = useText();
const { isBusy, attempt } = useAttempt();

const wholeBoard = 'board';
const perPerson = shallowRef(3);
const perObject = shallowRef(1);
const area = shallowRef<string>(wholeBoard);
/** Minutes, or how else the vote ends. */
const duration = shallowRef<(typeof timerSuggestions)[number] | 'open' | 'date'>('open');
const openedAt = clock.at(Date.now());
const range = endRange(openedAt);
const end = shallowRef(usualEnd(openedAt));
const isEndWrong = shallowRef(false);
const guestsMayVote = shallowRef(false);

const counts = Array.from({ length: limits.votesPerPerson }, (_, index) => index + 1);
const objectCounts = computed(() => counts.filter((count) => count <= perPerson.value));
watch(perPerson, (most) => {
  perObject.value = Math.min(perObject.value, most);
});
const areas = computed(() => [
  { value: wholeBoard, label: text('vote.board') },
  ...frames.map(({ id, name }) => ({ value: id, label: name })),
]);
const durations = computed(() => [
  { value: 'open' as const, label: text('vote.unlimited') },
  ...timerSuggestions.map((count) => ({
    value: count,
    label: text('workshop.timer.suggestion', { count }),
  })),
  { value: 'date' as const, label: text('vote.untilDate') },
]);

async function start(): Promise<void> {
  const endsAt = duration.value === 'date' ? endFrom(end.value, clock.at(Date.now())) : null;
  isEndWrong.value = duration.value === 'date' && endsAt === null;
  if (isEndWrong.value) return;
  const hasStarted = await attempt(() =>
    voting.start({
      question: question.value.trim(),
      perPerson: perPerson.value,
      perObject: perObject.value,
      guestsMayVote: guestsMayVote.value,
      frame: area.value === wholeBoard ? null : area.value,
      durationMs: typeof duration.value === 'number' ? duration.value * 60_000 : null,
      endsAt,
    }),
  );
  if (!hasStarted) return;
  question.value = '';
  emit('started');
}
</script>

<template>
  <form class="flex flex-col gap-3" novalidate @submit.prevent="start">
    <UFormField :label="text('vote.question')">
      <UInput
        v-model="question"
        autofocus
        :maxlength="limits.voteQuestionCharacters"
        class="w-full"
      />
    </UFormField>
    <div class="grid grid-cols-2 gap-3">
      <UFormField :label="text('vote.perPerson')">
        <USelect v-model="perPerson" :items="counts" class="w-full" />
      </UFormField>
      <UFormField :label="text('vote.perObject')">
        <USelect v-model="perObject" :items="objectCounts" class="w-full" />
      </UFormField>
      <UFormField v-if="frames.length > 0" :label="text('vote.area')">
        <USelect v-model="area" :items="areas" class="w-full" />
      </UFormField>
      <UFormField :label="text('workshop.timer.choices')">
        <USelect v-model="duration" :items="durations" class="w-full" />
      </UFormField>
    </div>
    <UFormField
      v-if="duration === 'date'"
      :label="text('vote.endsAt')"
      v-bind="isEndWrong ? { error: text('vote.endOutOfRange') } : {}"
    >
      <UInput v-model="end" type="datetime-local" required v-bind="range" class="w-full" />
    </UFormField>
    <USwitch
      v-model="guestsMayVote"
      :label="text('vote.guests')"
      v-bind="guestsMayVote ? { description: text('vote.guestsHint') } : {}"
    />
    <div>
      <UButton
        type="submit"
        :label="text('vote.start')"
        :disabled="isBusy || question.trim() === ''"
      />
    </div>
  </form>
</template>

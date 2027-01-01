<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { WorkshopState } from '@zukumi/model/service';
import { useLaterParts } from '~/loading/use-later-parts';
import StripButton from '~/look/StripButton.vue';
import { currentMe } from '~/session/session';
import { concernsOfEnding, endingOf, endsForeignSlides, type EndingConcern } from './agenda';
import { useAttempt } from './use-attempt';
import type { Workshop } from './use-workshop';

/** Ends the agenda at any step. Asks first if something else is still running. */
const { workshop, state, current } = defineProps<{
  workshop: Workshop;
  state: WorkshopState;
  current: Id;
}>();
const text = useText();
const { isBusy, attempt } = useAttempt();
const { rarePart } = useLaterParts();
const EndAgendaDialog = rarePart(() => import('./EndAgendaDialog.vue'));

/** The step the question is about, because somebody else may go on meanwhile. */
const asked = shallowRef<{ readonly from: Id; readonly concerns: EndingConcern[] } | null>(null);

function end(from: Id): void {
  asked.value = null;
  // During an update, a server of the version before may still answer.
  void attempt(() => workshop.startNextStep(endingOf(from)), {
    invalid_request: text('problem.unavailable'),
  });
}

function ask(): void {
  const concerns = concernsOfEnding(state, workshop.clock.at(Date.now()));
  const isHarmless = concerns.length === 0;
  if (isHarmless && !endsForeignSlides(state, currentMe.value?.person.id ?? null)) end(current);
  else asked.value = { from: current, concerns };
}
</script>

<template>
  <StripButton :disabled="isBusy" @click="ask">{{ text('agenda.end') }}</StripButton>
  <EndAgendaDialog
    v-if="asked"
    :concerns="asked.concerns"
    :presenter="state.presentation?.presenter ?? null"
    @confirm="end(asked.from)"
    @close="asked = null"
  />
</template>

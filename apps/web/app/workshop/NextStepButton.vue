<script setup lang="ts">
import type { WorkshopState } from '@zukumi/model/service';
import StripButton from '~/look/StripButton.vue';
import { nextStepOf } from './agenda';
import EndAgendaButton from './EndAgendaButton.vue';
import { useAttempt } from './use-attempt';
import type { Workshop } from './use-workshop';

/** Goes on in the agenda or ends it. Nothing without one. */
const { workshop, state } = defineProps<{ workshop: Workshop; state: WorkshopState }>();
const text = useText();
const { isBusy, attempt } = useAttempt();

const current = computed(() => state.agenda.current);
const hasNext = computed(() => nextStepOf(state.agenda)?.type === 'step');
</script>

<template>
  <StripButton
    v-if="hasNext"
    :disabled="isBusy"
    @click="attempt(() => workshop.startNextStep({ from: current }))"
  >
    {{ text(current === null ? 'agenda.begin' : 'agenda.next') }}
  </StripButton>
  <EndAgendaButton v-if="current !== null" :workshop="workshop" :state="state" :current="current" />
</template>

<script setup lang="ts">
import type { WorkshopState } from '@zukumi/model/service';
import StripButton from '~/look/StripButton.vue';
import { nextStepOf } from './agenda';
import { useAttempt } from './use-attempt';
import type { Workshop } from './use-workshop';

/** Goes on in the agenda. Nothing without one. */
const { workshop, agenda } = defineProps<{ workshop: Workshop; agenda: WorkshopState['agenda'] }>();
const text = useText();
const { isBusy, attempt } = useAttempt();

const label = computed(() => {
  const next = nextStepOf(agenda);
  if (next === null) return null;
  if (next.type === 'end') return text('agenda.end');
  return agenda.current === null ? text('agenda.begin') : text('agenda.next');
});
</script>

<template>
  <StripButton
    v-if="label !== null"
    :disabled="isBusy"
    @click="attempt(() => workshop.startNextStep(agenda.current))"
  >
    {{ label }}
  </StripButton>
</template>

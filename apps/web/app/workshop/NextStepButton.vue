<script setup lang="ts">
import type { WorkshopState } from '@zukumi/model';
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
  <button
    v-if="label !== null"
    type="button"
    class="next min-h-9 rounded-sm px-2.5 text-label underline underline-offset-4 pointer-coarse:min-h-11"
    :disabled="isBusy"
    @click="attempt(() => workshop.startNextStep(agenda.current))"
  >
    {{ label }}
  </button>
</template>

<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { WorkshopPatch, WorkshopState } from '@zukumi/model/service';
import { announce } from '~/announce/announcer';
import { shuffled } from '~/notes/shuffled';
import StripBar from '~/look/StripBar.vue';
import StripButton from '~/look/StripButton.vue';
import { usePersonName } from '~/people/use-person-name';
import { useAttempt } from '~/workshop/use-attempt';
import type { Workshop } from '~/workshop/use-workshop';
import { nextTurn, shuffleRest, skipTurn, turnOf } from './turns';

/** Says whose turn it is and who follows. */
const { workshop, turns, own, mayControl } = defineProps<{
  workshop: Workshop;
  turns: NonNullable<WorkshopState['turns']>;
  own: Id | null;
  mayControl: boolean;
}>();
const text = useText();
const personName = usePersonName();
const { isBusy, attempt } = useAttempt();

const turn = computed(() => turnOf(turns));
const current = computed(() => {
  if (turn.value === null) return '';
  const { now } = turn.value;
  return now.id === own ? text('turns.you') : text('turns.now', { name: personName(now) });
});
const following = computed(() => {
  const next = turn.value?.next ?? null;
  if (next === null) return null;
  return next.id === own ? text('turns.youNext') : text('turns.next', { name: personName(next) });
});
watch(current, (words) => {
  if (words !== '') announce(words);
});

function change(next: WorkshopPatch['turns']): void {
  if (next !== undefined) void attempt(() => workshop.change({ turns: next }));
}
</script>

<template>
  <StripBar v-if="turn" :label="text('turns.title')" data-area="strip">
    <div class="flex min-w-0 flex-wrap items-center justify-center gap-x-4 py-1.5">
      <p class="min-w-0 break-words text-title">{{ current }}</p>
      <p v-if="following" class="min-w-0 break-words text-small">{{ following }}</p>
      <p v-if="turn.count > 1" class="text-small tabular-nums">
        {{ text('turns.position', { number: turn.number, count: turn.count }) }}
      </p>
    </div>
    <div v-if="mayControl" class="flex flex-wrap items-center justify-center gap-1">
      <template v-if="turn.next">
        <StripButton :disabled="isBusy" @click="change(nextTurn(turns) ?? undefined)">
          {{ text('turns.forth') }}
        </StripButton>
        <StripButton :disabled="isBusy" @click="change(skipTurn(turns) ?? undefined)">
          {{ text('turns.skip') }}
        </StripButton>
        <StripButton
          v-if="shuffleRest(turns, shuffled)"
          :disabled="isBusy"
          @click="change(shuffleRest(turns, shuffled) ?? undefined)"
        >
          {{ text('turns.shuffle') }}
        </StripButton>
      </template>
      <StripButton :disabled="isBusy" @click="change(null)">
        {{ text('turns.end') }}
      </StripButton>
    </div>
  </StripBar>
</template>

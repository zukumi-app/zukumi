<script setup lang="ts">
import { limits, type VoteInfo } from '@zukumi/model';
import StripBar from '~/look/StripBar.vue';
import { useAttempt } from '~/workshop/use-attempt';
import { endText } from './end-date';
import type { Voting } from './use-voting';

/** What the vote is about, how many votes are left, and afterwards the way to the ranking. */
const { voting, vote, mayControl } = defineProps<{
  voting: Voting;
  vote: VoteInfo;
  mayControl: boolean;
}>();
const emit = defineEmits<{ ranking: []; hide: [] }>();
const text = useText();
const formats = useFormats();
const { isBusy, attempt } = useAttempt();
const { own, takesPart, progress } = voting;
/** A vote over days names its end. A shorter one counts down above. */
const end = computed(() => {
  const { endsAt } = vote;
  const isFar = endsAt !== null && Date.parse(endsAt) - Date.now() > limits.longestTimerMs;
  return isFar ? endText(endsAt, formats.value) : null;
});
</script>

<template>
  <StripBar :label="text('vote.title')" data-area="strip">
    <div class="flex min-w-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 py-1.5">
      <p class="min-w-0 text-title text-balance break-words">{{ vote.question }}</p>
      <div
        v-if="vote.result === null"
        class="flex flex-wrap items-center justify-center gap-x-4 text-small tabular-nums"
      >
        <!-- Everything takes its room before it has loaded, so that no button moves away. -->
        <p v-if="takesPart" :class="{ invisible: !own }">
          {{ text('vote.left', { left: own?.left ?? vote.perPerson, total: vote.perPerson }) }}
        </p>
        <p v-if="end">{{ text('vote.until', { end }) }}</p>
        <p :class="{ invisible: !progress }">
          {{ text('vote.progress', { done: progress?.done ?? 0, total: progress?.total ?? 0 }) }}
        </p>
      </div>
      <p v-else class="text-small">{{ text('vote.ended') }}</p>
    </div>
    <template v-if="vote.result === null">
      <div class="flex flex-wrap items-center justify-center gap-x-4">
        <button
          v-if="takesPart && own?.left !== 0"
          type="button"
          class="action"
          :class="{ invisible: !own }"
          :disabled="isBusy"
          @click="attempt(() => voting.report(!own?.isDone))"
        >
          <!-- Both words take the same place, so that the button stays under the pointer. -->
          <span class="grid *:[grid-area:1/1]">
            <span :class="{ invisible: own?.isDone }">{{ text('vote.done') }}</span>
            <span :class="{ invisible: !own?.isDone }">{{ text('vote.notDone') }}</span>
          </span>
        </button>
        <button
          v-if="mayControl"
          type="button"
          class="action"
          :disabled="isBusy"
          @click="attempt(() => voting.close())"
        >
          {{ text('vote.end') }}
        </button>
      </div>
    </template>
    <template v-else>
      <div class="flex items-center gap-x-4">
        <button type="button" class="action" @click="emit('ranking')">
          {{ text('vote.ranking') }}
        </button>
        <button type="button" class="action" @click="emit('hide')">{{ text('vote.hide') }}</button>
      </div>
    </template>
  </StripBar>
</template>

<style scoped>
.action {
  border-radius: var(--sr-rounded-sm);
  font-size: var(--sr-typography-label-font-size);
  font-weight: var(--sr-typography-label-font-weight);
  min-block-size: 36px;
  text-decoration: underline;
  text-underline-offset: 4px;
}

@media (pointer: coarse) {
  .action {
    min-block-size: 44px;
  }
}
</style>

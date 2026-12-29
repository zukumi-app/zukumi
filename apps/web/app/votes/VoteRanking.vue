<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { VoteInfo } from '@zukumi/model/service';
import LoadProblem from '~/look/LoadProblem.vue';
import { loadVotes } from './routes';

/** The numbers of a closed vote. Who has voted for what is not known any more. */
const { board, latest, nameOf } = defineProps<{
  board: Id;
  latest: Id;
  /** `null` for an object that is gone. */
  nameOf: (object: Id) => string | null;
}>();
const emit = defineEmits<{ show: [object: Id]; close: [] }>();
const text = useText();
const problemText = useProblemText();

const votes = shallowRef<VoteInfo[] | null>(null);
const problem = shallowRef<unknown>(null);
const chosen = shallowRef(latest);

async function load(): Promise<void> {
  problem.value = null;
  try {
    votes.value = (await loadVotes(board)).filter(({ result }) => result !== null);
  } catch (error) {
    problem.value = error;
  }
}
void load();

const items = computed(() =>
  (votes.value ?? []).map(({ id, question }) => ({ value: id, label: question })),
);
/** The newest one if the wanted one is not among the latest. */
const vote = computed(
  () => votes.value?.find(({ id }) => id === chosen.value) ?? votes.value?.[0] ?? null,
);
/** Equal numbers share a place. */
const ranking = computed(() => {
  const ranked = vote.value?.result?.ranking ?? [];
  return ranked.flatMap(({ object, votes: count }) => {
    const name = nameOf(object);
    const place = ranked.findIndex((other) => other.votes === count) + 1;
    return name === null ? [] : [{ object, name, count, place }];
  });
});
</script>

<template>
  <USlideover open :title="text('vote.ranking')" @update:open="emit('close')">
    <template #body>
      <LoadProblem v-if="problem" :reason="problemText(problem)" @retry="load" />
      <div v-else-if="vote" class="flex flex-col gap-4">
        <UFormField v-if="items.length > 1" :label="text('vote.chosen')">
          <USelect
            :model-value="vote.id"
            :items="items"
            class="w-full"
            @update:model-value="chosen = $event"
          />
        </UFormField>
        <h2 v-else class="text-title break-words">{{ vote.question }}</h2>
        <p class="text-small text-ink-soft">
          {{ text('vote.voters', { count: vote.result?.voters ?? 0 }) }}
        </p>
        <ol v-if="ranking.length > 0" class="flex flex-col gap-1">
          <li v-for="{ object, name, count, place } in ranking" :key="object">
            <button
              type="button"
              class="flex min-h-11 w-full items-baseline gap-3 rounded-sm px-2 py-2 text-start hover:bg-hover"
              @click="emit('show', object)"
            >
              <span class="w-6 shrink-0 text-ink-soft tabular-nums">{{ place }}.</span>
              <span class="min-w-0 flex-1 break-words"
                ><bdi>{{ name }}</bdi></span
              >
              <span class="shrink-0 text-label tabular-nums">{{
                text('vote.count', { count })
              }}</span>
            </button>
          </li>
        </ol>
        <p v-else>{{ text('vote.none') }}</p>
      </div>
      <p v-else role="status" class="late text-ink-soft">
        {{ text(votes === null ? 'common.loading' : 'vote.none') }}
      </p>
    </template>
  </USlideover>
</template>

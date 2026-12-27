<script setup lang="ts">
import type { BoardDates, BoardDetails } from '@zukumi/model';
import { loadBoardDates } from '~/api/routes';
import DialogFrame from '~/look/DialogFrame.vue';
import { usePersonName } from '~/people/use-person-name';
import { usePlaceText } from '~/teams/use-place-text';

/** What is known about the board as a whole. Never who has worked on it how much. */
const { board, objects } = defineProps<{ board: BoardDetails; objects: number }>();
const emit = defineEmits<{ close: [] }>();

const text = useText();
const problemText = useProblemText();
const formats = useFormats();
const personName = usePersonName();
const placeText = usePlaceText();

const dates = shallowRef<BoardDates | null>(null);
const problem = shallowRef<unknown>(null);

async function load(): Promise<void> {
  problem.value = null;
  try {
    dates.value = await loadBoardDates(board.id);
  } catch (error) {
    problem.value = error;
  }
}
void load();

/** The server names the day in UTC. In another zone it would become the one before. */
const dayOf = (day: string) =>
  new Intl.DateTimeFormat(formats.value, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(day),
  );

const facts = computed(() => {
  const { place } = board;
  const known = dates.value;
  return [
    [
      text('boards.details.owner'),
      place.type === 'personal' ? personName(place.owner) : place.team.name,
    ],
    [text('boards.details.place'), placeText.place(place)],
    [text('boards.details.objects'), new Intl.NumberFormat(formats.value).format(objects)],
    ...(known === null
      ? []
      : [
          [
            text('boards.details.created'),
            known.createdOn === null ? text('boards.details.unknown') : dayOf(known.createdOn),
          ],
          [
            text('boards.details.changed'),
            known.changedOn === null ? text('boards.details.never') : dayOf(known.changedOn),
          ],
        ]),
  ];
});
</script>

<template>
  <DialogFrame :title="text('boards.details.title', { board: board.name })" @close="emit('close')">
    <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3">
      <template v-for="[name, value] in facts" :key="name">
        <dt class="text-ink-soft">{{ name }}</dt>
        <dd class="min-w-0 break-words">{{ value }}</dd>
      </template>
    </dl>
    <p v-if="!dates && !problem" role="status" class="late mt-3 text-ink-soft">
      {{ text('boards.details.loading') }}
    </p>
    <div v-if="problem" role="alert" class="mt-4 flex flex-col items-start gap-3">
      <p>{{ problemText(problem) }}</p>
      <UButton color="neutral" variant="outline" :label="text('common.retry')" @click="load" />
    </div>
  </DialogFrame>
</template>

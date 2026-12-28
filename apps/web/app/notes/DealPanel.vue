<script setup lang="ts">
import { dealEvenly, plainText, type Id, type ObjectOf } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { usePersonName } from '~/people/use-person-name';
import ArrangePanel from './ArrangePanel.vue';
import type { Note, TitledColumn } from './column-plan';
import { shuffled } from './shuffled';

type Frame = ObjectOf<'frame'>;

/** Deals notes to people or frames, as evenly as possible and by chance. */
const { notes, people, frames } = defineProps<{
  notes: readonly Note[];
  people: readonly PersonRef[];
  frames: readonly Frame[];
}>();
const emit = defineEmits<{
  columns: [columns: TitledColumn[]];
  frames: [dealt: ReadonlyMap<Frame, readonly Id[]>];
  apply: [];
  close: [];
}>();
const text = useText();
const personName = usePersonName();

const to = shallowRef<'people' | 'frames'>('people');
const left = shallowRef<ReadonlySet<Id>>(new Set());
/** Counts how often the person wants another result. */
const attempt = shallowRef(0);

const targetItems = computed(() =>
  (['people', 'frames'] as const).map((value) => ({ value, label: text(`notes.deal.${value}`) })),
);
const targets = computed(() =>
  to.value === 'people'
    ? people.map((person) => ({ id: person.id, name: personName(person) }))
    : frames.map((frame) => ({ id: frame.id, name: titleOf(frame) })),
);
const chosen = computed(() => targets.value.filter(({ id }) => !left.value.has(id)));
const dealt = computed(() => {
  toValue(attempt);
  return dealEvenly(
    notes.map(({ id }) => id),
    chosen.value.map(({ id }) => id),
    shuffled,
  );
});

function titleOf({ texts }: Frame): string {
  const title = texts['text'] === undefined ? '' : plainText(texts['text'].content).trim();
  return title === '' ? text('notes.deal.untitled') : title;
}

function choose(id: Id, isChosen: boolean): void {
  const others = [...left.value].filter((each) => each !== id);
  left.value = new Set(isChosen ? others : [...others, id]);
}

watch(
  dealt,
  (result) => {
    if (to.value === 'frames') {
      const known = new Map(frames.map((frame) => [frame.id, frame]));
      emit(
        'frames',
        new Map(
          [...result].flatMap(([id, own]): [Frame, Id[]][] => {
            const frame = known.get(id);
            return frame === undefined ? [] : [[frame, own]];
          }),
        ),
      );
      return;
    }
    const known = new Map(notes.map((note) => [note.id, note]));
    emit(
      'columns',
      chosen.value.map(({ id, name }) => ({
        title: name,
        notes: (result.get(id) ?? []).flatMap((note) => known.get(note) ?? []),
      })),
    );
  },
  { immediate: true },
);
</script>

<template>
  <ArrangePanel
    :title="text('notes.deal.title')"
    :can-apply="chosen.length > 0"
    @apply="emit('apply')"
    @close="emit('close')"
  >
    <URadioGroup v-model="to" :legend="text('notes.deal.to')" :items="targetItems" />
    <p v-if="targets.length === 0" class="text-small">{{ text('notes.deal.noFrames') }}</p>
    <fieldset v-else class="flex flex-col gap-2">
      <legend class="mb-2 text-label">{{ text('notes.deal.targets') }}</legend>
      <div v-for="{ id, name } in targets" :key="id" class="flex items-center gap-3">
        <UCheckbox
          class="min-w-0 flex-1"
          :label="name"
          :model-value="!left.has(id)"
          @update:model-value="choose(id, $event === true)"
        />
        <span v-if="!left.has(id)" class="shrink-0 text-small tabular-nums">
          {{ text('notes.deal.count', { count: dealt.get(id)?.length ?? 0 }) }}
        </span>
      </div>
    </fieldset>
    <p v-if="targets.length > 0 && chosen.length === 0" role="status" class="text-small">
      {{ text('notes.deal.none') }}
    </p>
    <template #actions>
      <UButton
        color="neutral"
        variant="outline"
        :label="text('notes.deal.again')"
        :disabled="chosen.length === 0"
        @click="attempt += 1"
      />
    </template>
  </ArrangePanel>
</template>

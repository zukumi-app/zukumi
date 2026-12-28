<script setup lang="ts">
import { dealEvenly, randomGroups, type GroupSplit, type Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import ArrangePanel from '~/notes/ArrangePanel.vue';
import { shuffled } from '~/notes/shuffled';
import type { TitledGroup } from './people-plans';
import { usePersonName } from './use-person-name';

/** Puts everybody on the board, into groups by chance, or onto frames. The board shows it first. */
const { people, frames } = defineProps<{
  people: readonly PersonRef[];
  frames: readonly { readonly id: Id; readonly name: string }[];
}>();
const emit = defineEmits<{
  all: [people: Id[]];
  groups: [groups: TitledGroup[]];
  frames: [dealt: ReadonlyMap<Id, readonly Id[]>];
  apply: [];
  close: [];
  /** Nothing is to be shown any more, however the panel was left. */
  end: [];
}>();
const text = useText();
const personName = usePersonName();

type Plan = 'all' | 'groups' | 'frames';
const plan = shallowRef<Plan>('all');
const plans = computed(() =>
  (['all', 'groups', 'frames'] as const).map((value) => ({
    value,
    label: text(`figures.plan.${value}`),
    disabled: value === 'frames' && frames.length === 0,
  })),
);
const splitBy = shallowRef<'groups' | 'size'>('groups');
const splits = computed(() =>
  (['groups', 'size'] as const).map((value) => ({
    value,
    label: text(`figures.plan.by.${value}`),
  })),
);
const amount = shallowRef(2);
const left = shallowRef<ReadonlySet<Id>>(new Set());
/** Counts how often the person wants another result. */
const attempt = shallowRef(0);

const chosen = computed(() => people.map(({ id }) => id).filter((id) => !left.value.has(id)));
const names = computed(() => new Map(people.map((person) => [person.id, personName(person)])));
const groups = computed<TitledGroup[]>(() => {
  toValue(attempt);
  if (plan.value !== 'groups' || chosen.value.length === 0) return [];
  const count = Number.isNaN(amount.value) ? 1 : Math.max(1, Math.floor(amount.value));
  const split: GroupSplit = splitBy.value === 'groups' ? { groups: count } : { size: count };
  return randomGroups(chosen.value, split, shuffled).map((ids, index) => ({
    title: text('figures.plan.group', { number: index + 1 }),
    people: ids,
  }));
});
const dealt = computed(() => {
  toValue(attempt);
  const targets = plan.value === 'frames' ? frames.map(({ id }) => id) : [];
  return dealEvenly(chosen.value, targets, shuffled);
});
/** The same in words, for whoever does not see the board. */
const listed = computed(() => {
  if (plan.value === 'groups') return groups.value;
  if (plan.value === 'all') return [];
  return frames.map(({ id, name }) => ({ title: name, people: dealt.value.get(id) ?? [] }));
});
const canShuffle = computed(() => plan.value !== 'all' && chosen.value.length > 1);

function choose(id: Id, isChosen: boolean): void {
  const others = [...left.value].filter((each) => each !== id);
  left.value = new Set(isChosen ? others : [...others, id]);
}

watch(
  [plan, chosen, groups, dealt],
  () => {
    if (plan.value === 'groups') emit('groups', groups.value);
    else if (plan.value === 'frames') emit('frames', dealt.value);
    else emit('all', chosen.value);
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  emit('end');
});
</script>

<template>
  <ArrangePanel
    :title="text('figures.plan.title')"
    :can-apply="chosen.length > 0"
    @apply="emit('apply')"
    @close="emit('close')"
  >
    <URadioGroup v-model="plan" :legend="text('figures.plan.what')" :items="plans" />
    <template v-if="plan === 'groups'">
      <URadioGroup v-model="splitBy" :legend="text('figures.plan.split')" :items="splits" />
      <UFormField :label="text(`figures.plan.by.${splitBy}`)">
        <UInput v-model.number="amount" type="number" min="1" :max="people.length" class="w-24" />
      </UFormField>
    </template>
    <fieldset class="flex flex-col gap-2">
      <legend class="mb-2 text-label">{{ text('figures.plan.people') }}</legend>
      <UCheckbox
        v-for="person in people"
        :key="person.id"
        :label="personName(person)"
        :model-value="!left.has(person.id)"
        @update:model-value="choose(person.id, $event === true)"
      />
    </fieldset>
    <dl
      v-if="listed.length > 0"
      :aria-label="text('figures.plan.preview')"
      class="flex flex-col gap-2 text-small"
    >
      <div v-for="(group, index) in listed" :key="index">
        <dt class="text-label">{{ group.title }}</dt>
        <dd v-for="id in group.people" :key="id">{{ names.get(id) }}</dd>
      </div>
    </dl>
    <template #actions>
      <UButton
        color="neutral"
        variant="outline"
        :label="text('figures.plan.again')"
        :disabled="!canShuffle"
        @click="attempt += 1"
      />
    </template>
  </ArrangePanel>
</template>

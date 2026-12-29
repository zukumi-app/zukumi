<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import ArrangePanel from '~/notes/ArrangePanel.vue';
import { shuffled } from '~/notes/shuffled';
import { usePersonName } from '~/people/use-person-name';
import { useAttempt } from '~/workshop/use-attempt';
import type { Workshop } from '~/workshop/use-workshop';

/** Prepares the order of turns, or draws one person by lot. Nobody else sees it before it counts. */
const { workshop, people } = defineProps<{
  workshop: Workshop;
  /** Everybody on the board, also the own person. */
  people: readonly PersonRef[];
}>();
const emit = defineEmits<{ close: [] }>();
const text = useText();
const personName = usePersonName();
const { attempt } = useAttempt();

const what = shallowRef<'order' | 'draw'>('order');
const whatItems = computed(() =>
  (['order', 'draw'] as const).map((value) => ({ value, label: text(`turns.plan.${value}`) })),
);
const left = shallowRef<ReadonlySet<Id>>(new Set());
/** By chance at first. Whoever joins later comes at the end. */
const order = shallowRef<readonly Id[]>(shuffled(people.map(({ id }) => id)));
watch(
  () => people.map(({ id }) => id),
  (ids) => {
    const stayed = order.value.filter((id) => ids.includes(id));
    order.value = [...stayed, ...ids.filter((id) => !stayed.includes(id))];
  },
);

const listed = computed(() => {
  const known = new Map(people.map((person) => [person.id, person]));
  return order.value.flatMap((id) => known.get(id) ?? []).filter(({ id }) => !left.value.has(id));
});
const drawn = computed(() => listed.value[0] ?? null);

function choose(id: Id, isChosen: boolean): void {
  const others = [...left.value].filter((each) => each !== id);
  left.value = new Set(isChosen ? others : [...others, id]);
}

/** Changes places with the neighbour in the list. */
function move(index: number, by: -1 | 1): void {
  const ids = listed.value.map(({ id }) => id);
  const [moved, other] = [ids[index], ids[index + by]];
  if (moved === undefined || other === undefined) return;
  ids[index] = other;
  ids[index + by] = moved;
  order.value = [...ids, ...left.value];
}

const isApplied = shallowRef(false);

/** Stays open if it fails, otherwise the order would have to be put together again. */
async function apply(): Promise<void> {
  const ids = (what.value === 'draw' ? listed.value.slice(0, 1) : listed.value).map(({ id }) => id);
  if (await attempt(() => workshop.change({ turns: { people: ids, position: 0 } }))) emit('close');
  else isApplied.value = false;
}
</script>

<template>
  <ArrangePanel
    v-model:applied="isApplied"
    :title="text('turns.title')"
    :can-apply="listed.length > 0"
    @apply="apply"
    @close="emit('close')"
  >
    <URadioGroup v-model="what" :legend="text('turns.plan.what')" :items="whatItems" />
    <fieldset class="flex flex-col gap-2">
      <legend class="mb-2 text-label">{{ text('turns.plan.people') }}</legend>
      <UCheckbox
        v-for="person in people"
        :key="person.id"
        :label="personName(person)"
        :model-value="!left.has(person.id)"
        @update:model-value="choose(person.id, $event === true)"
      />
    </fieldset>
    <p v-if="listed.length === 0" role="status" class="text-small">{{ text('turns.plan.none') }}</p>
    <p v-else-if="what === 'draw' && drawn" role="status" class="text-body">
      {{ text('turns.plan.drawn', { name: personName(drawn) }) }}
    </p>
    <ol v-else :aria-label="text('turns.plan.preview')" class="flex flex-col gap-1">
      <li v-for="(person, index) in listed" :key="person.id" class="flex items-center gap-1">
        <span class="w-6 shrink-0 text-small tabular-nums">{{ index + 1 }}.</span>
        <span class="min-w-0 flex-1 truncate"
          ><bdi>{{ personName(person) }}</bdi></span
        >
        <BarButton
          :label="text('turns.plan.up', { name: personName(person) })"
          :disabled="index === 0"
          @click="move(index, -1)"
        >
          <AppIcon name="arrow" class="-rotate-90" />
        </BarButton>
        <BarButton
          :label="text('turns.plan.down', { name: personName(person) })"
          :disabled="index === listed.length - 1"
          @click="move(index, 1)"
        >
          <AppIcon name="arrow" class="rotate-90" />
        </BarButton>
      </li>
    </ol>
    <template #actions>
      <UButton
        color="neutral"
        variant="outline"
        :label="text('turns.plan.again')"
        :disabled="listed.length < 2"
        @click="order = shuffled(order)"
      />
    </template>
  </ArrangePanel>
</template>

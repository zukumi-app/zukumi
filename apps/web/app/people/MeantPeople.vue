<script setup lang="ts">
import type { Assignable, Id } from '@zukumi/model';
import type { PeopleOnBoard } from '@zukumi/model/service';
import { assigningByName, meantPeople } from './meant-people';
import PersonFigure from './PersonFigure.vue';
import { usePersonName } from './use-person-name';

/** Offers to put somebody in charge whose name stands in a field for something else. */
const { typed, objects } = defineProps<{ typed: string; objects: readonly Assignable[] }>();
const emit = defineEmits<{ assigned: [] }>();
const text = useText();
const personName = usePersonName();
const assigning = inject(assigningByName, null);

const isAsked = computed(() => assigning?.isOffered() === true && typed.trim() !== '');
const onBoard = shallowRef<PeopleOnBoard>({ people: [], assignable: [] });
watch(isAsked, (isNow) => {
  if (!isNow || assigning === null) return;
  assigning
    .loadPeople()
    .then((loaded) => {
      onBoard.value = loaded;
    })
    // Whoever is here is found without the list.
    .catch(() => undefined);
});
const people = computed(() =>
  isAsked.value && assigning !== null
    ? meantPeople(
        typed,
        objects,
        { present: assigning.present(), onBoard: onBoard.value },
        personName,
      )
    : [],
);

function assign(person: Id): void {
  assigning?.assign(
    person,
    objects.map(({ id }) => id),
  );
  emit('assigned');
}
</script>

<template>
  <div
    v-if="people.length > 0"
    role="group"
    :aria-label="text('assign.label')"
    class="flex flex-col items-start gap-2"
  >
    <UButton
      v-for="person in people"
      :key="person.id"
      color="neutral"
      variant="outline"
      size="md"
      class="max-w-full"
      @click="assign(person.id)"
    >
      <PersonFigure
        :id="person.id"
        :name="person.name"
        :color="person.color"
        :picture="person.picture"
        class="h-6"
      />
      <span class="truncate">{{ text('assign.byName', { name: personName(person) }) }}</span>
    </UButton>
  </div>
</template>

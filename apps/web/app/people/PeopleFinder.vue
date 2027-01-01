<script setup lang="ts">
import type { Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import type { PeopleToChoose } from './assigning';
import type { Share } from './changing-assignee';
import PersonRow from './PersonRow.vue';
import { usePeopleSearch } from './use-people-search';
import { usePersonName } from './use-person-name';

/** All people to choose from, to be searched. The field has the focus, the arrow keys move below it. */
const { people, own, counts, shares, isFree, begun } = defineProps<{
  people: PeopleToChoose;
  own: Id;
  counts: ReadonlyMap<Id, number>;
  /** Of how many of the objects each person takes care. */
  shares: ReadonlyMap<Id, Share>;
  /** Whether nobody takes care of any of it. */
  isFree: boolean;
  /** What the person has typed before the field was there. */
  begun: string;
}>();
const emit = defineEmits<{ choose: [person: Id | null, event: KeyboardEvent | MouseEvent] }>();
const text = useText();
const personName = usePersonName();
const id = useId();
const list = useTemplateRef<HTMLElement>('list');
const root = useTemplateRef<HTMLElement>('root');

const { query, found, count, isAsked } = usePeopleSearch(
  () => people,
  () => own,
);
query.value = begun;
const groups = computed(() =>
  (['here', 'away'] as const)
    .map((name) => ({ name, people: found.value[name] }))
    .filter((group) => group.people.length > 0),
);
/** In the order in which they stand there. Nobody is one of them as long as no name is wanted. */
const options = computed<readonly (Id | null)[]>(() => [
  ...(isAsked.value ? [] : [null]),
  ...groups.value.flatMap((group) => group.people.map((person) => person.id)),
]);
/** Without a question nothing is chosen, so that Enter takes nobody by surprise. */
const chosen = shallowRef(isAsked.value ? 0 : -1);
watch(query, () => {
  chosen.value = isAsked.value ? 0 : -1;
});

/** At once, because the next character is on its way. A finger only opens its keyboard by touching the field. */
onMounted(() => {
  const isTouched = globalThis.matchMedia('(pointer: coarse)').matches;
  if (begun !== '' || !isTouched) root.value?.querySelector('input')?.focus();
});

const optionId = (person: Id | null): string => `${id}-${person ?? 'nobody'}`;
const isChosen = (person: Id | null): boolean => options.value[chosen.value] === person;
const nameOf = (person: PersonRef): string =>
  person.id === own ? text('assign.you', { name: personName(person) }) : personName(person);

/** The next name can follow at once. */
function choose(person: Id | null, event: KeyboardEvent | MouseEvent): void {
  emit('choose', person, event);
  query.value = '';
}

function onKeydown(event: KeyboardEvent): void {
  const { length } = options.value;
  if (event.isComposing || length === 0) return;
  if (event.key === 'Enter') {
    const person = options.value[chosen.value];
    if (person !== undefined) choose(person, event);
  } else if (event.key === 'ArrowDown') chosen.value = (chosen.value + 1) % length;
  else if (event.key === 'ArrowUp')
    chosen.value = (Math.max(chosen.value, 0) - 1 + length) % length;
  else return;
  event.preventDefault();
  void nextTick(() => {
    list.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  });
}
</script>

<template>
  <div ref="root" class="flex flex-col gap-2">
    <UInput
      v-model="query"
      class="w-full"
      role="combobox"
      aria-expanded="true"
      aria-autocomplete="list"
      :aria-controls="`${id}-list`"
      :aria-activedescendant="
        options[chosen] === undefined ? undefined : optionId(options[chosen] ?? null)
      "
      :aria-label="text('assign.search')"
      :placeholder="text('assign.search')"
      @keydown="onKeydown"
    />
    <p role="status" class="px-1 text-small text-ink-soft" :class="{ 'sr-only': !isAsked }">
      {{ isAsked ? (count === 0 ? text('assign.noMatch') : text('assign.found', { count })) : '' }}
    </p>
    <div
      :id="`${id}-list`"
      ref="list"
      role="listbox"
      :aria-label="text('assign.label')"
      class="h-72 max-h-[40dvh] overflow-y-auto"
    >
      <div
        v-if="!isAsked"
        :id="optionId(null)"
        role="option"
        :aria-selected="isChosen(null)"
        class="flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 hover:bg-hover aria-selected:bg-hover"
        :class="{ 'font-semibold': isFree }"
        @click="choose(null, $event)"
      >
        {{ text('assign.nobody') }}
      </div>
      <div
        v-for="group in groups"
        :key="group.name"
        role="group"
        :aria-labelledby="`${id}-${group.name}`"
      >
        <p :id="`${id}-${group.name}`" class="px-2 pt-2 pb-1 text-small text-ink-soft">
          {{ text(`assign.${group.name}`) }}
        </p>
        <div
          v-for="person in group.people"
          :id="optionId(person.id)"
          :key="person.id"
          role="option"
          :aria-selected="isChosen(person.id)"
          class="flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 hover:bg-hover aria-selected:bg-hover"
          :class="{ 'font-semibold': shares.get(person.id) === 'all' }"
          @click="choose(person.id, $event)"
        >
          <PersonRow
            :person="person"
            :name="nameOf(person)"
            :count="counts.get(person.id) ?? 0"
            :is-away="group.name === 'away'"
          />
          <span v-if="shares.get(person.id) === 'all'" class="shrink-0">
            <AppIcon name="check" /><span class="sr-only">{{ text('assign.inCharge') }}</span>
          </span>
          <span v-else-if="shares.get(person.id) === 'some'" class="shrink-0 text-small">{{
            text('assign.partly')
          }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

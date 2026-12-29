<script setup lang="ts">
import type { Id, Point, Assignable } from '@zukumi/model';
import type { PeopleOnBoard, PersonRef } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import { useRovingFocus } from '~/look/roving-focus';
import { vTip } from '~/look/tip';
import { isInCharge, isMixed, peopleToChoose, suggestedPeople } from './changing-assignee';
import PeopleFinder from './PeopleFinder.vue';
import PersonFigure from './PersonFigure.vue';
import { mostAtOnce, ownFirst } from './present';
import { usePersonName, useShortName } from './use-person-name';

/** Who takes care of notes and cards. One click gives them to somebody, a second one takes them back. */
const { at, objects, own, present, known, recent, counts, loadPeople } = defineProps<{
  at: Point;
  objects: readonly Assignable[];
  own: Id;
  /** Everybody who is here, the own person first. */
  present: readonly PersonRef[];
  /** What is known about the people of the board until the answer is there. */
  known: PeopleOnBoard;
  /** Whom the person has chosen before, the last one first. */
  recent: readonly Id[];
  /** How much each person takes care of already. */
  counts: ReadonlyMap<Id, number>;
  loadPeople: () => Promise<PeopleOnBoard>;
}>();
const emit = defineEmits<{
  assign: [person: Id | null];
  /** The person goes on with more notes. */
  hold: [person: Id];
  close: [];
}>();
const text = useText();
const formats = useFormats();
const personName = usePersonName();
const shortName = useShortName();
const row = useTemplateRef<HTMLElement>('row');
const roving = useRovingFocus(row);

/** Besides the own person, once the row cannot show everybody. */
const suggestedCount = mostAtOnce - 1;

const onBoard = shallowRef<PeopleOnBoard>(known);
const people = computed(() => peopleToChoose(objects, present, onBoard.value));
const everybody = computed(() =>
  ownFirst([...people.value.here, ...people.value.away], own, personName, formats.value),
);
const hasMany = computed(() => everybody.value.length > mostAtOnce);

/** Stay where they are for as long as the row is open. */
const suggested = shallowRef<readonly PersonRef[]>([]);
function suggest(): void {
  const others = everybody.value.filter(({ id }) => id !== own);
  suggested.value = suggestedPeople(others, {
    count: suggestedCount,
    recent,
    counts,
    shown: suggested.value,
  });
}
suggest();
void loadPeople()
  .then((loaded) => {
    onBoard.value = loaded;
    suggest();
  })
  // Whoever is here can be chosen without the list.
  .catch(() => undefined);

const choiceClass =
  'flex min-h-15 w-16 flex-col items-center gap-0.5 rounded-sm px-0.5 py-1 hover:bg-hover aria-pressed:bg-active aria-pressed:text-on-active';

const inCharge = computed(() => everybody.value.find(({ id }) => isInCharge(id, objects)) ?? null);
const shown = computed(() => {
  if (!hasMany.value) return everybody.value;
  const self = everybody.value.filter(({ id }) => id === own);
  const isShown = [...self, ...suggested.value].some(({ id }) => id === inCharge.value?.id);
  // A click has to be able to take back what is given.
  return inCharge.value === null || isShown
    ? [...self, ...suggested.value]
    : [...self, ...suggested.value.slice(0, -1), inCharge.value];
});

/** Null while the row is shown. */
const begun = shallowRef<string | null>(null);

/** Whoever begins to type looks for a name, wherever the focus is in the row. */
function onKeydown(event: KeyboardEvent): void {
  const { key, ctrlKey, metaKey, altKey } = event;
  if (key === 'Escape') {
    // A tooltip on the focused figure would otherwise take it.
    event.preventDefault();
    emit('close');
    return;
  }
  if (begun.value !== null) return;
  const isCharacter = key.length === 1 && key !== ' ' && !ctrlKey && !metaKey && !altKey;
  if (!isCharacter && key !== 'Dead') return;
  event.preventDefault();
  begun.value = isCharacter ? key : '';
}

function choose(person: Id | null, { shiftKey }: KeyboardEvent | MouseEvent): void {
  if (person !== null && shiftKey) {
    emit('assign', person);
    emit('hold', person);
  } else emit('assign', person !== null && isInCharge(person, objects) ? null : person);
  emit('close');
}

function shownName(person: PersonRef): string {
  if (person.id === own) return text('assign.self');
  return shortName(person, everybody.value);
}

/** Has to contain what stands on the button, which a shortened name of a guest does not. */
function spokenName(person: PersonRef): string {
  const [short, name] = [shownName(person), personName(person)];
  return person.id !== own && name.includes(short) ? name : text('assign.named', { short, name });
}
</script>

<template>
  <UPopover
    open
    :content="{
      align: 'start',
      side: 'bottom',
      sideOffset: 8,
      onCloseAutoFocus: (event: Event) => event.preventDefault(),
    }"
    @update:open="emit('close')"
  >
    <!-- Gives the panel its place and its name. -->
    <span
      class="absolute size-px overflow-hidden"
      :style="{ left: `${at.x}px`, top: `${at.y}px` }"
      aria-hidden="true"
      >{{ text('assign.label') }}</span
    >
    <template #content>
      <div class="flex max-w-[min(44rem,calc(100vw-30px))] flex-col gap-3 p-3" @keydown="onKeydown">
        <p v-if="isMixed(objects)" class="px-1 text-small text-ink-soft">
          {{ text('assign.mixed') }}
        </p>
        <PeopleFinder
          v-if="begun !== null"
          :people="people"
          :own="own"
          :counts="counts"
          :in-charge="inCharge?.id ?? null"
          :is-free="isInCharge(null, objects)"
          :begun="begun"
          @choose="choose"
        />
        <div
          v-else
          ref="row"
          role="group"
          :aria-label="text('assign.label')"
          class="flex flex-wrap gap-1"
          @keydown="roving.onKeydown"
          @focusin="roving.onFocusin"
        >
          <button
            v-for="person in shown"
            :key="person.id"
            v-tip="{ text: personName(person) }"
            type="button"
            :class="choiceClass"
            :aria-label="spokenName(person)"
            :aria-pressed="isInCharge(person.id, objects)"
            @click="choose(person.id, $event)"
          >
            <PersonFigure
              :id="person.id"
              :color="person.color"
              :picture="person.picture"
              class="h-8"
            />
            <span class="line-clamp-2 max-w-full text-small break-words">{{
              shownName(person)
            }}</span>
          </button>
          <button
            type="button"
            :class="choiceClass"
            :aria-pressed="isInCharge(null, objects)"
            @click="choose(null, $event)"
          >
            <span class="grid h-8 place-items-center"><AppIcon name="close" /></span>
            <span class="text-small">{{ text('assign.nobody') }}</span>
          </button>
          <button v-if="hasMany" type="button" :class="choiceClass" @click="begun = ''">
            <span class="grid h-8 place-items-center"><AppIcon name="people" /></span>
            <span class="text-small">{{ text('assign.all') }}</span>
          </button>
        </div>
        <p class="px-1 text-small text-ink-soft pointer-coarse:hidden">{{ text('assign.keep') }}</p>
      </div>
    </template>
  </UPopover>
</template>
